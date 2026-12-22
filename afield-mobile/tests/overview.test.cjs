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
    { module, exports: module.exports, require: (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)), URL, Date, Math, Set, Map },
  );
  return module.exports;
}
const ov = load("src/overview.ts");
const { findCity } = load("src/cities.ts");
const { airportCity } = load("src/segments.ts");
const { validConditions, defaultConditions, savePlanning } = load("src/planner.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));

const seg = (id, city, start, end) => ({ id, city, country: "Australia", start, end });
const flight = (id, from, to, date, time, number, arriveDate) => ({
  id, kind: "transfer", fromAirport: from, toAirport: to, date, time, departDate: date, departTime: time, arriveDate: arriveDate || date, number, query: from, buffer: 60,
});
const trip = {
  id: "t", name: "호주 & 상하이", city: "Sydney", country: "Australia", start: "2026-12-18", end: "2027-01-02", days: [], candidates: [],
  segments: [
    seg("a", "Sydney", "2026-12-19", "2026-12-21"),
    seg("b", "Uluru", "2026-12-21", "2026-12-23"),
    seg("c", "Melbourne", "2026-12-23", "2026-12-26"),
    seg("d", "Sydney", "2026-12-26", "2026-12-30"),
    { ...seg("e", "Shanghai", "2026-12-30", "2027-01-02"), country: "China" },
  ],
};
const planning = (extra) => ({ ...defaultConditions(trip), ...extra });

test("Uluru and its airport are known", () => {
  assert.equal(findCity("울룰루").name, "Uluru");
  assert.equal(findCity("Ayers Rock").name, "Uluru");
  assert.equal(airportCity("에어즈록(울룰루) 공항 · AYQ").city, "Uluru");
});

test("a multi-city trip lists every move and city, and counts what is missing", () => {
  const flights = [
    flight("f1", "인천국제공항 · ICN", "시드니 킹스포드 스미스 공항 · SYD", "2026-12-18", "21:40", "TW501", "2026-12-19"),
    flight("f2", "시드니 킹스포드 스미스 공항 · SYD", "상하이 푸둥국제공항 · PVG", "2026-12-30", "09:20", "MU744"),
  ];
  const { rows, gaps } = ov.tripOverview({ ...trip, planning: planning({ flights }) });
  assert.deepEqual(plain(rows.map((r) => (r.kind === "move" ? `move ${r.date} ${r.to || "home"} ${r.flight?.number || "-"}` : `city ${r.segment.city} ${r.nights.length}`))), [
    "move 2026-12-19 Sydney TW501",
    "city Sydney 2",
    "move 2026-12-21 Uluru -",
    "city Uluru 2",
    "move 2026-12-23 Melbourne -",
    "city Melbourne 3",
    "move 2026-12-26 Sydney -",
    "city Sydney 4",
    "move 2026-12-30 Shanghai MU744",
    "city Shanghai 3",
    "move 2027-01-02 home -",
  ]);
  // 4 moves without a flight + 5 cities without a stay.
  assert.equal(gaps, 9);
});

test("stays cover nights; a night can be marked as not needing a stay; a move as not a flight", () => {
  const stays = [
    { id: "s1", name: "Ovolo", query: "Sydney", checkIn: "2026-12-19", checkOut: "2026-12-21", inTime: "15:00", outTime: "11:00" },
    { id: "s2", name: "Shanghai hotel", query: "Shanghai", checkIn: "2026-12-30", checkOut: "2027-01-01", inTime: "15:00", outTime: "11:00" },
  ];
  const skips = [ov.nightKey("2027-01-01"), ov.moveKey("2026-12-26", "Sydney")];
  const { rows, gaps } = ov.tripOverview({ ...trip, planning: planning({ stays, skips }) });
  const city = (name, i = 0) => rows.filter((r) => r.kind === "city" && r.segment.city === name)[i];
  assert.deepEqual(plain(city("Sydney").missingNights), []);
  assert.deepEqual(plain(city("Shanghai").missingNights), []);
  assert.deepEqual(plain(city("Shanghai").skippedNights), ["2027-01-01"]);
  assert.equal(rows.find((r) => r.key === ov.moveKey("2026-12-26", "Sydney")).skipped, true);
  // moves: 5 - 1 skipped = 5 missing (incl. arrival & home); cities: Uluru, Melbourne, Sydney#2 = 3
  assert.equal(gaps, 5 - 1 + 1 + 3);
  // The next stay to add starts at the first night without one.
  assert.deepEqual(plain(ov.nextStayGap({ ...trip, planning: planning({ stays }) })), { checkIn: "2026-12-21", checkOut: "2026-12-23" });
});

test("skips are valid planning data and do not throw away an AI draft", () => {
  const c = planning({ skips: [ov.nightKey("2027-01-01")] });
  assert.equal(validConditions(c), true);
  assert.equal(validConditions({ ...c, skips: [1] }), false);
  const days = ov.nightsBetween(trip.start, "2027-01-03").map((date) => ({ date, items: [] }));
  const withDraft = { ...trip, days, planning: planning({}), planDraft: { rows: [] } };
  const saved = savePlanning([withDraft], "t", c);
  assert.equal(saved.ok, true);
  assert.deepEqual(plain(saved.trips[0].planDraft), { rows: [] });
  assert.deepEqual(plain(ov.toggleSkip(ov.toggleSkip([], "x"), "x")), []);
  // Marking a night works even when another stay is half filled in.
  const messy = { ...withDraft, planning: planning({ stays: [{ id: "x", name: "", query: "", checkIn: "2026-12-21", checkOut: "2026-12-20", inTime: "15:00", outTime: "11:00" }] }) };
  const marked = ov.setSkip([messy], "t", ov.nightKey("2027-01-01"), defaultConditions);
  assert.equal(marked.ok, true);
  assert.deepEqual(plain(marked.trips[0].planning.skips), ["night:2027-01-01"]);
});

test("an older single-city chapter still gets an overview", () => {
  const one = { id: "o", name: "파리", city: "Paris", start: "2026-05-01", end: "2026-05-04", days: [], candidates: [] };
  const { rows } = ov.tripOverview(one);
  assert.equal(rows.filter((r) => r.kind === "city").length, 1);
  assert.equal(rows.find((r) => r.kind === "city").nights.length, 3);
  assert.deepEqual(plain(ov.tripOverview({ ...one, start: "", end: "" }).rows), []);
});

const tc = load("src/tripCity.ts");
const { confirmCandidates } = load("src/instagram.ts");

test("a shared post goes to the chapter city it talks about", () => {
  assert.equal(tc.guessTripCity(trip, "멜버른 골목 브런치 맛집 3곳 🥐"), "Melbourne");
  assert.equal(tc.guessTripCity(trip, "Best dumplings in Shanghai"), "Shanghai");
  assert.equal(tc.guessTripCity(trip, "울룰루 일몰 명당"), "Uluru");
  // Not a chapter city, nothing named, or a tie: no guess.
  assert.equal(tc.guessTripCity(trip, "Paris bakery"), "");
  assert.equal(tc.guessTripCity(trip, "카페 투어"), "");
  assert.equal(tc.guessTripCity(trip, "Sydney vs Melbourne coffee"), "");
  // Address beats the old first-city area.
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "Hosier Ln, Melbourne VIC 3000, Australia" }), "Melbourne");
  assert.equal(tc.placeCity(trip, { area: "Sydney" }), "Sydney");
  // Suburb + state + postcode (no city name) and the memo also beat the old default area.
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "238 Gertrude St, Fitzroy VIC 3065, Australia" }), "Melbourne");
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "1 Macquarie St, Sydney NSW 2000" }), "Sydney");
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "Yulara NT 0872" }), "Uluru");
  assert.equal(tc.placeCity(trip, { area: "Sydney", note: "멜번에서 가장 기억에 남은 숨은 빈티지샵" }), "Melbourne");
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "Queen Victoria Building, 455 George St, Sydney NSW 2000" }), "Sydney");
  assert.equal(tc.placeCity(trip, { area: "" }), "");
  // A street named after another city: the state decides.
  assert.equal(tc.placeCity(trip, { area: "Sydney", address: "400 Sydney Rd, Brunswick VIC 3056" }), "Melbourne");
  // The traveler's own pick beats the memo and the default area, not an address that names a city.
  assert.equal(tc.placeCity(trip, { area: "Sydney", city: "Shanghai", note: "멜번 친구 추천", address: "1 Unknown Lane" }), "Shanghai");
  assert.equal(tc.placeCity(trip, { area: "Sydney", city: "Sydney", address: "Watson Pl, Melbourne VIC 3000" }), "Melbourne");
  assert.equal(tc.placeCity(trip, { area: "Sydney", city: "Paris" }), "Sydney");
  const one = { city: "Paris", start: "2026-05-01", end: "2026-05-04" };
  assert.equal(tc.placeCity(one, { area: "" }), "Paris");
  const seg = load("src/segments.ts");
  assert.equal(seg.cityName("uluru"), "Uluru");
  assert.equal(seg.cityName("melbourne"), "Melbourne");
});

test("places saved from a post in a multi-city chapter get that post's city", () => {
  const post = { id: "p1", name: "멜버른 브런치", url: "", caption: "멜버른 골목 브런치\nHigher Ground", owner: "", username: "", collection: "", category: "카페", candidates: [{ id: "c1", name: "Higher Ground", kind: "caption", confidence: "high" }] };
  const vague = { ...post, id: "p2", name: "브런치", caption: "주말 브런치\nTop Paddock", candidates: [{ id: "c2", name: "Top Paddock", kind: "caption", confidence: "high" }] };
  const t = { ...trip, candidates: [], importedPlaces: [], inspirations: [post, vague] };
  const r = confirmCandidates([t], "t", [{ postId: "p1", candidateId: "c1" }, { postId: "p2", candidateId: "c2" }]);
  assert.equal(r.ok, true);
  const placesBy = Object.fromEntries(r.trips[0].importedPlaces.map((p) => [p.name, p]));
  assert.equal(placesBy["Higher Ground"].area, "Melbourne");
  assert.equal(placesBy["Higher Ground"].query, "Higher Ground Melbourne");
  // Unknown city stays open instead of being filed under the first city.
  assert.equal(placesBy["Top Paddock"].area, "");
});

const cap = load("src/capture.ts");
test("a screen recording attached to an imported post becomes its capture, ready to read", () => {
  const post = { id: "p", name: "릴스", url: "https://www.instagram.com/reel/X/", caption: "", owner: "", username: "", collection: "", category: "", candidates: [] };
  const t = { ...trip, inspirations: [post] };
  const picked = { kind: "screen_recording", media: [{ id: "m1", uri: "file:///a.jpg" }, { id: "m2", uri: "file:///b.jpg" }], videoDurationMs: 12000 };
  const r = cap.attachPostCapture([t], "t", "p", picked, "2026-12-14T00:00:00Z");
  assert.equal(r.ok, true);
  assert.equal(r.post.capture.kind, "screen_recording");
  assert.equal(r.post.capture.media.length, 2);
  assert.equal(r.post.capture.extraction.status, "not_requested");
  // Adding more keeps what was there and drops duplicates.
  const again = cap.attachPostCapture(r.trips, "t", "p", { kind: "screenshots", media: [{ id: "m3", uri: "file:///b.jpg" }, { id: "m4", uri: "file:///c.jpg" }] }, "2026-12-14T01:00:00Z");
  assert.equal(again.post.capture.media.length, 3);
  assert.equal(again.post.capture.kind, "screen_recording");
  assert.equal(cap.attachPostCapture([t], "t", "nope", picked, "x").ok, false);
});

const ce = load("src/candidateEditing.ts");
test("removing a candidate keeps its post seen, refuses scheduled places, and restores in place", () => {
  const place = (id, posts) => ({ id, name: id, category: "", area: "", description: "", image: "", query: id, sourcePostIds: posts, matchStatus: "needs_confirmation" });
  const t = {
    ...trip, candidates: ["a", "b", "c"], importedPlaces: [place("a", ["p"]), place("b", ["p"]), place("c", ["q"])],
    inspirations: [{ id: "p", candidates: [] }, { id: "q", candidates: [] }],
    days: [{ date: "2026-12-20", items: [{ id: "e", placeId: "c", name: "c", time: "10:00" }] }],
  };
  const r = ce.removeCandidate([t], "t", "b");
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.trips[0].candidates), ["a", "c"]);
  assert.equal(r.trips[0].importedPlaces.length, 2);
  assert.equal(r.trips[0].inspirations[0].reviewed, "saved");
  assert.equal(ce.removeCandidate([t], "t", "c").ok, false);
  const back = ce.restoreCandidate(r.trips, r.removed);
  assert.deepEqual(plain(back.trips[0].candidates), ["a", "b", "c"]);
  assert.deepEqual(plain(back.trips[0].importedPlaces.map((p) => p.id)), ["a", "b", "c"]);
  assert.equal(back.trips[0].inspirations[0].reviewed, undefined);
});

test("captured carousel text becomes the place memo, not just the caption", () => {
  const ig = load("src/instagram.ts");
  const caption = "시드니 가면 강제 아침형 인간이 됩니다. (가게들이 새벽같이 빨리 열고 빨리 닫음)";
  const screenText = [
    "[img-3] anotherthing.mag",
    "팔로우",
    "3/13",
    "날씨 좋은 날 야외 테라스에 앉아주세요. 제발",
    "#1 Paramount Coffee Project",
    "서리힐즈",
    "이게 시드니다.... 최애 카페 제일 먼저 소개드립니다. 분위기 미침.",
    "51",
    "anotherthing.mag 시드니 가면 강제 아침형 인간이 됩니다. (가게들이 새벽같이 빨리 열고 빨리 닫음)",
    "[img-4] 라떼 아트 is 예술 ..",
    "후드 굿즈 <3",
    "따뜻한 플랫화이트 너무 맛있었어요. (분위기 값도 조금 쳐줌)",
    "[img-5] #2 Single O",
    "서리힐즈 두 번째 카페",
  ].join("\n");
  const note = ig.placeNoteFromScreen(screenText, "Paramount Coffee Project", [], caption);
  assert.match(note, /최애 카페/);
  assert.match(note, /플랫화이트/);
  assert.doesNotMatch(note, /Single O|팔로우|anotherthing|3\/13|강제 아침형/);
  const full = ig.placeNoteFromPost({ caption, capture: { screenText }, candidates: [] }, "Paramount Coffee Project");
  assert.match(full, /최애 카페[\s\S]*강제 아침형/);
  // The extraction's own description wins when the service returns one.
  const described = ig.placeNoteFromPost(
    { caption, capture: { screenText }, candidates: [{ name: "Paramount Coffee Project", description: "최애 카페. 플랫화이트 맛집" }] },
    "Paramount Coffee Project",
  );
  assert.match(described, /^최애 카페\. 플랫화이트 맛집/);
});

test("feed screenshots of one carousel: each slide's overlay text is its place's memo", () => {
  const ig = load("src/instagram.ts");
  const header = ["10:47", "5G", "Instagram", "gongdid.design", "y.e.j.u.n.e", "ucg. · early brunch", "팔로우"];
  const footer = [
    "427", "8", "91", "1,422",
    "y.e.j.u.n.e 시드니 브런치 맛집 찾으신다면 끝까지 보세요",
    "시드니 10년 이상 살고 있는 누나들에게 찐 브런치 또간집들을 받아왔습니다.. 진심이 담긴 브런치 맛집들 소중한 사람들과 즐겨보세요 :)",
    "📍 Igniis Bake & Roast",
  ];
  const slides = [
    ["Luigi Panini", "써리힐즈에 있는 샌드위치 가게.", "Sicilia, Milano는 꼭 먹어보는 것을 추천하고", "날씨 좋은 날에 야외 테이블에서 여유를 즐겨보자."],
    ["Room Ten", "유명한 Pina 카페 바로 옆에 있는 작은 카페.", "샌드위치랑 샐러드는 실패 없다. 따뜻한 맛차도 필수."],
    ["Igniis Bake & Roast", "빵이 맛있는 로스터리 카페."],
    ["The Brothers cafe", "현지인들이 줄 서는 동네 카페."],
    ["5 Loaves 2 Fish", "메뉴가 뻔하지 않은 브런치 카페.", "공간은 협소하니 참고하자."],
  ];
  const full = slides.map((s, i) => [`[m${i}] ${header[0]}`, ...header.slice(1), `${i + 3}/9`, "y.e.j.u.n.e", ...s, ...footer].join("\n")).join("\n");
  // The service may also drop the repeated header/caption from the later images.
  const deduped = slides.map((s, i) => [`[m${i}] ${s[0]}`, ...s.slice(1), ...(i ? [] : footer)].join("\n")).join("\n");
  for (const screenText of [full, deduped]) {
    const post = { caption: "", capture: { screenText }, candidates: slides.map((s) => ({ name: s[0] })) };
    const luigi = ig.placeNoteFromPost(post, "Luigi Panini");
    assert.match(luigi, /^써리힐즈에 있는 샌드위치 가게\./);
    assert.match(luigi, /야외 테이블/);
    assert.doesNotMatch(luigi, /Pina|브런치 맛집|ucg|10:47|Instagram|427/);
    const igniis = ig.placeNoteFromPost(post, "Igniis Bake & Roast");
    assert.equal(igniis, "빵이 맛있는 로스터리 카페.");
    assert.equal(ig.placeNoteFromPost(post, "5 Loaves 2 Fish"), "메뉴가 뻔하지 않은 브런치 카페.\n공간은 협소하니 참고하자.");
    assert.equal(ig.placeNoteFromPost(post, "Room Ten"), "유명한 Pina 카페 바로 옆에 있는 작은 카페.\n샌드위치랑 샐러드는 실패 없다. 따뜻한 맛차도 필수.");
  }
});

test("a list post's opening line does not follow every place saved from it", () => {
  const ig = load("src/instagram.ts");
  const caption = "에디터가 간 곳 중 정말 좋았던 곳만\n모으고 또 모아 여러분께 소개해드립니다!\n맛집부터 쇼핑, 카페까지";
  const screenText = "[m0] Luigi Panini\n써리힐즈에 있는 샌드위치 가게.\n[m1] Room Ten\n작은 카페.";
  const post = { caption, capture: { screenText }, candidates: [{ name: "Luigi Panini" }, { name: "Room Ten" }] };
  assert.equal(ig.placeNoteFromPost(post, "Luigi Panini"), "써리힐즈에 있는 샌드위치 가게.");
  assert.equal(ig.placeNoteFromPost({ ...post, capture: { screenText: "" } }, "Room Ten"), "");
  // A post about one place still starts its memo with the caption.
  assert.match(ig.placeNoteFromPost({ caption, candidates: [{ name: "Luigi Panini" }] }, "Luigi Panini"), /^에디터가/);
});

test("a #tag list image becomes one place per tag with the line under it as its memo", () => {
  const cap = load("src/capture.ts");
  const screenText = [
    "[img-1] #armorica",
    "캐주얼한 프렌치를 먹고싶다면 바로 여기. 공연도 하고 분위기 너무 좋음",
    "#Smallsdeli",
    "역대급 맛있는 샌드위치집 (현지인들밖에 없음)",
    "#sailsonlavenderbay",
    "물가 바로 옆에 붙어있는 끝내주는 레스토랑",
    "#chubbycheekspaddington",
    "중독적인 맛의 타이집",
    "#barcopains",
    "스테이크부터 굴, 빠떼, 등등 다양한 요리가 있는 와인바",
    "#nomadsydney",
    "멜번과 시드니 두군데서 엄청 유명한 힙한 레스토랑",
    "#Avners",
    "갓 오픈하 샌드위치집 (거의 식당수준으로 양많음)",
    "#kimusabi",
    "아시아에서는 잘 못보는 서양식 퓨전 스시들을 파는 곳. 독특하고 진짜 맛있음!",
  ].join("\n");
  const found = cap.hashtagListCandidates(screenText);
  assert.equal(found.length, 8);
  assert.deepEqual(plain(found.map((c) => c.name)), [
    "Armorica", "Smalls Deli", "Sails on Lavender Bay", "Chubby Cheeks Paddington",
    "Bar Copains", "Nomad Sydney", "Avners", "Kimusabi",
  ]);
  assert.match(found[1].description, /샌드위치집/);
  // A hashtag cloud is not a list of places.
  assert.equal(cap.hashtagListCandidates("#sydney #travel #cafe").length, 0);
  // Merged into the extraction, with descriptions kept on names the service already found.
  const post = { id: "p", candidates: [], capture: { kind: "screenshots", media: [], screenText: "" } };
  const merged = cap.mergeExtraction(post, {
    ok: true, at: "2026-12-14T00:00:00Z",
    result: { candidates: [{ id: "x", name: "Smalls Deli", kind: "screen", confidence: "high" }], screenText },
  });
  assert.equal(merged.added, 8);
  assert.match(merged.post.candidates.find((c) => c.name === "Smalls Deli").description, /샌드위치집/);
});

test("description lines read as places can be merged into one place with a memo", () => {
  const ed = load("src/candidateEditing.ts");
  const trips = [{ id: "t", city: "Sydney", days: [], candidates: [], inspirations: [{ id: "p", name: "post", caption: "", candidates: [
    { id: "a", name: "Paramount Coffee Project", kind: "screen", confidence: "high" },
    { id: "b", name: "이게 시드니다", kind: "screen", confidence: "low" },
    { id: "c", name: "플랫화이트 맛있음", kind: "screen", confidence: "low", description: "분위기 값" },
    { id: "d", name: "Single O", kind: "screen", confidence: "high" },
  ] }] }];
  const r = ed.mergePostCandidates(trips, "t", "p", "a", ["a", "b", "c"]);
  assert.equal(r.ok, true);
  const cands = r.trips[0].inspirations[0].candidates;
  assert.deepEqual(plain(cands.map((c) => c.name)), ["Paramount Coffee Project", "Single O"]);
  assert.equal(cands[0].description, "이게 시드니다\n플랫화이트 맛있음\n분위기 값");
  assert.equal(ed.mergePostCandidates(trips, "t", "p", "a", ["a"]).ok, false);
});

test("same address places are found, merged with memo and sources, or kept apart; revisits become must-go", () => {
  const d = load("src/duplicates.ts");
  const planner = load("src/planner.ts");
  const place = (id, extra) => ({ id, name: id, query: id, image: "", area: "Sydney", category: "카페", description: "", sourcePostIds: [], matchStatus: "confirmed", ...extra });
  const trip = {
    id: "t", city: "Sydney", start: "2030-12-19", end: "2030-12-22", candidates: ["a", "b", "c"],
    importedPlaces: [
      place("a", { address: "80 Commonwealth St, Surry Hills NSW 2010, Australia", note: "최애 카페", sourcePostIds: ["p1"] }),
      place("b", { address: "80 Commonwealth St, Surry Hills NSW 2010", note: "플랫화이트", sourcePostIds: ["p2"] }),
      place("c", { googlePlaceId: "g1", address: "1 Other St, Sydney NSW 2000" }),
    ],
    days: [{ date: "2030-12-19", items: [{ id: "e1", name: "b", time: "09:00", placeId: "b", visitedOn: "2030-12-19" }] }],
  };
  const pairs = d.findDuplicates(trip);
  assert.equal(pairs.length, 1);
  const [keep, drop] = d.keeperOf(trip, ...pairs[0]);
  assert.equal(keep.id, "b", "the scheduled one stays");
  const merged = d.mergePlaces([trip], "t", keep.id, drop.id).trips[0];
  const b = merged.importedPlaces.find((p) => p.id === "b");
  assert.deepEqual(plain(b.sourcePostIds), ["p2", "p1"]);
  assert.match(b.note, /플랫화이트[\s\S]*최애 카페/);
  assert.ok(!merged.candidates.includes("a"));
  const apart = d.markNotDuplicate([trip], "t", "a", "b").trips[0];
  assert.equal(d.findDuplicates(apart).length, 0);

  const again = d.markRevisit([merged], "t", "b", "아침 커피로");
  assert.equal(again.ok, true);
  const t2 = again.trips[0];
  const copy = t2.importedPlaces.find((p) => p.id === again.id);
  assert.equal(copy.revisitOf, "b");
  assert.match(copy.note, /^또 가고 싶어요 · 아침 커피로/);
  assert.equal(t2.days[0].items[0].visitedOn, "2030-12-19", "the first visit stays recorded");
  assert.ok(planner.defaultConditions(t2).mustIds.includes(again.id));
  assert.equal(d.markRevisit(again.trips, "t", "b").id, again.id, "asking twice keeps one revisit");
});

test("a move can be set to train/bus/car/ferry and back to undecided", () => {
  const trip = { id: "t", city: "Sydney", start: "2030-12-18", end: "2030-12-24", candidates: [], days: [],
    segments: [{ id: "s1", city: "Sydney", start: "2030-12-18", end: "2030-12-21" }, { id: "s2", city: "Uluru", start: "2030-12-21", end: "2030-12-24" }],
    planning: { skips: [] } };
  const key = ov.tripOverview(trip).rows.find((r) => r.kind === "move" && r.to === "Uluru").key;
  const fallback = () => ({ skips: [] });
  let t = ov.setMoveMode([trip], "t", key, "bus", fallback).trips[0];
  let row = ov.tripOverview(t).rows.find((r) => r.key === key);
  assert.equal(row.mode, "bus");
  assert.equal(row.skipped, true);
  t = ov.setMoveMode([t], "t", key, undefined, fallback).trips[0];
  row = ov.tripOverview(t).rows.find((r) => r.key === key);
  assert.equal(row.mode, undefined);
  assert.equal(row.skipped, false);
});

test("hundreds of places are grouped per day within the day's city, must-go first, capped by pace", () => {
  const { groupDays, km } = require("../scripts/large-plan.cjs");
  const where = (q) => { const [lat, lng] = q.split(",").map(Number); return { lat, lng }; };
  const places = [];
  for (let i = 0; i < 300; i++) places.push({ id: "p" + i, query: `${-33.8 + (i % 30) * 0.01},${151.2 + Math.floor(i / 30) * 0.01}`, city: i < 200 ? "Sydney" : "Melbourne", must: i === 150 });
  const days = [
    { date: "2030-12-19", city: "Sydney" }, { date: "2030-12-20", city: "Sydney" },
    { date: "2030-12-24", city: "Melbourne" },
  ];
  const groups = groupDays(days, places, 6, where);
  assert.equal(groups.length, 3);
  assert.ok(groups.every((g) => g.placeIds.length === 6));
  assert.ok(groups[0].placeIds.includes("p150"), "must-go goes in first");
  assert.ok(groups[2].placeIds.every((id) => Number(id.slice(1)) >= 200), "Melbourne day only gets Melbourne places");
  const spread = (g) => Math.max(...g.queries.map((a) => Math.max(...g.queries.map((b) => km(where(a), where(b))))));
  assert.ok(spread(groups[1]) < 5, "a day stays within a few km");
});

test("picking both Sydney segments plans one range with only Sydney places, must-go first, capped", () => {
  const pick = load("src/segmentPick.ts");
  const trip = {
    id: "t", name: "호주", city: "Sydney", country: "Australia", start: "2026-12-19", end: "2026-12-30", days: [], candidates: [],
    segments: [
      { id: "s1", city: "Sydney", country: "Australia", start: "2026-12-19", end: "2026-12-21" },
      { id: "u", city: "Uluru", country: "Australia", start: "2026-12-21", end: "2026-12-23" },
      { id: "m", city: "Melbourne", country: "Australia", start: "2026-12-23", end: "2026-12-26" },
      { id: "s3", city: "Sydney", country: "Australia", start: "2026-12-26", end: "2026-12-30" },
    ],
  };
  const places = [
    ...Array.from({ length: 118 }, (_, i) => ({ id: `syd${i}`, address: `${i} George St, Sydney NSW 2000, Australia` })),
    { id: "mel", address: "1 Flinders St, Melbourne VIC 3000, Australia" },
  ];
  const both = pick.segmentSelection(trip, places, ["s1", "s3"], ["syd117", "mel"], 250);
  assert.equal(both.rangeStart, "2026-12-19");
  assert.equal(both.rangeEnd, "2026-12-30");
  assert.equal(both.selectedIds.length, 118);
  assert.equal(both.selectedIds[0], "syd117");
  assert.deepEqual(plain(both.mustIds), ["syd117"]);
  const first = pick.segmentSelection(trip, places, ["s1"], [], 100);
  assert.equal(first.rangeEnd, "2026-12-20");
  assert.equal(first.selectedIds.length, 100);
  assert.equal(pick.segmentSelection(trip, places, [], [], 100), undefined);
});
