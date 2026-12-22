const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const vm = require("node:vm");
const React = require("react");
const { create, act } = require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT = true;
// One copy of each file per top-level load, so files that import each other don't load forever.
function moduleFor(path, storage, loaded = new Map()) {
  if (loaded.has(path)) return loaded.get(path).exports;
  const module = { exports: {} };
  loaded.set(path, module);
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const resolver = (name) =>
    ["./routeChecks", "./routeFacts", "./visitTiming"].includes(name)
      ? moduleFor("src/" + name.slice(2) + ".ts", storage, loaded)
      : name === "@react-native-async-storage/async-storage"
        ? storage
        : name === "./placeText"
          ? moduleFor("src/placeText.ts", storage, loaded)
          : name === "./replanning"
            ? moduleFor("src/replanning.ts", storage, loaded)
            : name === "./duration"
              ? moduleFor("src/duration.ts", storage, loaded)
              : name === "./visits"
                ? moduleFor("src/visits.ts", storage, loaded)
                : name === "./manualEditing"
                  ? moduleFor("src/manualEditing.ts", storage, loaded)
                  : name === "./journal"
                    ? moduleFor("src/journal.ts", storage, loaded)
                    : name === "./planner"
                      ? moduleFor("src/planner.ts", storage, loaded)
                      : name === "./data"
                        ? moduleFor("src/data.ts", storage, loaded)
                        : name === "./activities"
                          ? moduleFor("src/activities.ts", storage, loaded)
                          : name === "./instagram"
                            ? moduleFor("src/instagram.ts", storage, loaded)
                            : name === "./capture"
                              ? moduleFor("src/capture.ts", storage, loaded)
                            : name === "./backup"
                              ? moduleFor("src/backup.ts", storage, loaded)
                            : name === "./inbox"
                              ? moduleFor("src/inbox.ts", storage, loaded)
                            : name === "./routing"
                              ? moduleFor("src/routing.ts", storage, loaded)
                              : name === "./tripEditing"
                                ? moduleFor("src/tripEditing.ts", storage, loaded)
                                : name === "./planning"
                                  ? moduleFor("src/planning.ts", storage, loaded)
                                  : /^\.\/[A-Za-z]+$/.test(name) &&
                                      fs.existsSync("src/" + name.slice(2) + ".ts")
                                    ? moduleFor("src/" + name.slice(2) + ".ts", storage, loaded)
                                    : require(name);
  vm.runInNewContext(source, {
    exports: module.exports,
    module,
    require: resolver,
    URL,
    Date: class extends Date {
      constructor(...args) {
        super(...(args.length ? args : ["2026-11-14T00:00:00Z"]));
      }
    },
    Math,
    Set,
  });
  return module.exports;
}
async function mount(storage) {
  const { TripProvider, useTrips } = moduleFor("src/store.tsx", storage);
  let current;
  let tree;
  function Consumer() {
    current = useTrips();
    return null;
  }
  await act(async () => {
    tree = create(
      React.createElement(TripProvider, null, React.createElement(Consumer)),
    );
  });
  return {
    get current() {
      return current;
    },
    close: async () => act(async () => tree.unmount()),
  };
}
test("new trip, candidate and explicit plan persist and restore across a provider restart", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (key, value) => {
      raw = value;
    },
  };
  const first = await mount(storage);
  assert.equal(first.current.ready, true);
  let id;
  await act(async () => {
    id = first.current.create("가을 파리", "Paris", "2026-11-12", "2026-11-13");
    first.current.saveCandidate(id, "ofr");
    first.current.saveCandidate(id, "ofr");
  });
  await act(async () => {
    assert.equal(
      first.current.place(id, "ofr", "Ofr. Paris", "2026-11-13", "11:00").ok,
      true,
    );
  });
  await first.close();
  const restored = await mount(storage);
  const trip = restored.current.trips.find((t) => t.id === id);
  assert.equal(trip.name, "가을 파리");
  assert.equal(trip.candidates.length, 1);
  assert.equal(trip.days[0].items.length, 0);
  assert.equal(trip.days[1].items.length, 1);
  assert.equal(restored.current.trips[0].days[0].items[0].must, true);
  await restored.close();
});
test("failed or corrupt reads do not overwrite saved data", async () => {
  for (const raw of ["{bad json}", JSON.stringify([{ id: "bad" }])]) {
    let writes = 0;
    const view = await mount({
      getItem: async () => raw,
      setItem: async () => {
        writes++;
      },
    });
    assert.equal(view.current.loadFailed, true);
    assert.equal(writes, 0);
    assert.ok(view.current.error);
    await view.close();
  }
});
test("write failures are visible and a later write can recover", async () => {
  let failed = true;
  const view = await mount({
    getItem: async () => null,
    setItem: async () => {
      if (failed) throw Error("disk");
    },
  });
  await act(async () => view.current.saveCandidate("paris", "ofr"));
  assert.ok(view.current.error);
  failed = false;
  await act(async () => view.current.saveCandidate("paris", "carnavalet"));
  assert.equal(view.current.error, "");
  assert.equal(view.current.trips[0].candidates.length, 2);
  await view.close();
});

test("editing trip dates persists without changing candidates or schedules", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  await act(async () => view.current.saveCandidate("paris", "ofr"));
  await act(async () => {
    const result = view.current.edit("paris", {
      name: "가을 파리",
      city: "Paris",
      start: "2026-11-11",
      end: "2026-11-17",
    });
    assert.equal(result.ok, true);
  });
  await act(async () => {
    assert.equal(
      view.current.edit("paris", {
        name: "bad",
        city: "Paris",
        start: "",
        end: "",
      }).ok,
      false,
    );
  });
  await view.close();
  const restored = await mount(storage);
  const trip = restored.current.trips.find((t) => t.id === "paris");
  assert.equal(trip.name, "가을 파리");
  assert.equal(trip.start, "2026-11-11");
  assert.equal(trip.days[1].items[0].must, true);
  assert.equal(trip.candidates[0], "ofr");
  await restored.close();
});

test("location links and per-leg travel modes survive restart without moving entries", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  await act(async () => {
    assert.equal(
      view.current.bindLocation("paris", "2026-11-12", "original-1", {
        label: "출발지",
        query: "Square du Temple, Paris",
        description: "산책 출발",
      }).ok,
      true,
    );
    assert.equal(
      view.current.setMode(
        "paris",
        "2026-11-12",
        "original-1",
        "original-2",
        "transit",
      ).ok,
      true,
    );
  });
  await view.close();
  const restored = await mount(storage);
  const day = restored.current.trips[0].days[0];
  assert.equal(day.items[0].location.query, "Square du Temple, Paris");
  assert.equal(day.items[0].must, true);
  assert.equal(day.items[1].time, "14:00");
  assert.equal(
    day.travelModes[JSON.stringify(["original-1", "original-2"])],
    "transit",
  );
  await restored.close();
});

test("Instagram import, candidate review and explicit placement persist without resetting originals", async () => {
  const tsModule = moduleFor("src/instagram.ts", {});
  const posts = tsModule.parseInstagram(
    JSON.stringify([
      {
        name: "원본 게시물",
        url: "https://instagram.com/p/StoreTest1/",
        caption: "Cafe Example",
      },
    ]),
  )[0].posts;
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  const before = JSON.stringify(view.current.trips[0].days);
  await act(async () => {
    assert.equal(view.current.importInstagram("paris", posts).ok, true);
    assert.equal(view.current.importInstagram("paris", posts).ok, false);
    assert.equal(
      view.current.confirmInstagram("paris", [
        { postId: posts[0].id, candidateId: posts[0].candidates[0].id },
      ]).ok,
      true,
    );
  });
  const place = view.current.trips[0].importedPlaces[0];
  await act(async () => {
    assert.equal(
      view.current.place("paris", place.id, place.name, "2026-11-14", "11:00")
        .ok,
      false,
    );
  });
  assert.equal(JSON.stringify(view.current.trips[0].days), before);
  await act(async () => {
    assert.equal(
      view.current.confirmPlace("paris", place.id, {
        name: place.name,
        query: "Exact Street Paris",
        address: "Exact Street",
      }).ok,
      true,
    );
    assert.equal(
      view.current.place("paris", place.id, place.name, "2026-11-14", "11:00")
        .ok,
      true,
    );
  });
  await view.close();
  const restored = await mount(storage);
  const trip = restored.current.trips[0];
  assert.equal(trip.inspirations[0].url, posts[0].url);
  assert.equal(trip.importedPlaces[0].sourcePostIds[0], posts[0].id);
  assert.equal(trip.days[0].items[0].must, true);
  assert.equal(trip.days[2].items[0].location.query, "Exact Street Paris");
  assert.equal(trip.days[2].items[0].placeId, place.id);
  assert.equal(restored.current.trips[1].inspirations, undefined);
  await restored.close();
});

test("user activity tags survive restart alongside existing MUST and route preferences", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  await act(async () => {
    assert.equal(
      view.current.setTag("paris", "2026-11-12", "original-1", "shopping").ok,
      true,
    );
  });
  await view.close();
  const restored = await mount(storage);
  const entry = restored.current.trips[0].days[0].items[0];
  assert.equal(entry.tag, "shopping");
  assert.equal(entry.must, true);
  assert.equal(entry.name, "Le Marais 탐색");
  assert.equal(restored.current.trips[1].days.length, 0);
  await restored.close();
});

test("custom activity labels survive restart, reject invalid input and clear on standard selection", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  await act(async () => {
    assert.equal(
      view.current.setTag(
        "paris",
        "2026-11-12",
        "original-1",
        "sightseeing",
        "  야경  ",
      ).ok,
      true,
    );
    assert.equal(
      view.current.setTag("paris", "2026-11-12", "original-1", "other", " ").ok,
      false,
    );
    assert.equal(
      view.current.setTag(
        "paris",
        "2026-11-12",
        "original-1",
        "other",
        "a".repeat(21),
      ).ok,
      false,
    );
  });
  await view.close();
  const restored = await mount(storage);
  assert.equal(restored.current.trips[0].days[0].items[0].customTag, "야경");
  assert.equal(restored.current.trips[0].days[0].items[0].must, true);
  await act(async () =>
    restored.current.setTag("paris", "2026-11-12", "original-1", "shopping"),
  );
  assert.equal(restored.current.trips[0].days[0].items[0].customTag, undefined);
  await restored.close();
});

test("chapter deletion and restoration persist all schedules and leave other chapters unchanged", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  const before = JSON.stringify(
    view.current.trips.find((t) => t.id === "paris").days,
  );
  const other = JSON.stringify(
    view.current.trips.find((t) => t.id !== "paris"),
  );
  await act(async () =>
    assert.equal(view.current.deleteTrip("paris").ok, true),
  );
  assert.equal(
    view.current.trips.some((t) => t.id === "paris"),
    false,
  );
  assert.equal(view.current.deletedTrips[0].id, "paris");
  assert.equal(
    JSON.stringify(view.current.trips.find((t) => t.id !== "paris")),
    other,
  );
  await view.close();
  const restored = await mount(storage);
  assert.equal(restored.current.deletedTrips[0].id, "paris");
  await act(async () =>
    assert.equal(restored.current.restoreTrip("paris").ok, true),
  );
  assert.equal(
    JSON.stringify(restored.current.trips.find((t) => t.id === "paris").days),
    before,
  );
  assert.equal(restored.current.deletedTrips.length, 0);
  assert.equal(restored.current.deleteTrip("missing").ok, false);
  await restored.close();
});

test("bulk deletion validates all selected IDs before a single persistent update", async () => {
  let raw = null,
    writes = 0;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
      writes++;
    },
  };
  const view = await mount(storage);
  const ids = view.current.trips.slice(0, 2).map((t) => t.id);
  const before = JSON.stringify(view.current.trips);
  assert.equal(view.current.deleteTrips([ids[0], "missing"]).ok, false);
  assert.equal(JSON.stringify(view.current.trips), before);
  assert.equal(writes, 0);
  await act(async () =>
    assert.equal(view.current.deleteTrips([...ids, ids[0]]).ok, true),
  );
  await view.close();
  assert.equal(writes, 1);
  const restored = await mount(storage);
  assert.equal(restored.current.deletedTrips.length, 2);
  assert.equal(
    restored.current.trips.some((t) => ids.includes(t.id)),
    false,
  );
  await restored.close();
});

test("planning conditions and unapplied draft survive restart, then apply exactly once without replacing originals", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  let id;
  await act(async () => {
    id = view.current.addManualPlace(
      "paris",
      "Test Gallery",
      "Test Address Paris",
      "관광",
    ).placeIds[0];
  });
  const planner = moduleFor("src/planner.ts", storage);
  const conditions = planner.defaultConditions(view.current.trips[0]);
  await act(async () =>
    assert.equal(view.current.savePlanning("paris", conditions).ok, true),
  );
  const snapshot = planner.planningSnapshot(view.current.trips[0]);
  const draft = {
    id: "test-draft",
    generatedAt: new Date().toISOString(),
    baseSnapshot: snapshot,
    rows: [
      {
        id: "row1",
        date: "2026-11-15", // mid-trip planning starts tomorrow
        time: "10:00",
        duration: 60,
        kind: "place",
        name: "Test Gallery",
        placeId: id,
        query: "Test Address Paris",
        reason: "Test plan",
        tag: "sightseeing",
      },
    ],
    anchors: [],
    issues: [],
    unplaced: [],
  };
  const before = JSON.stringify(view.current.trips[0].days);
  await act(async () =>
    assert.equal(view.current.saveDraft("paris", draft).ok, true),
  );
  assert.equal(JSON.stringify(view.current.trips[0].days), before);
  await view.close();
  const restored = await mount(storage);
  assert.equal(restored.current.trips[0].planDraft.id, "test-draft");
  assert.equal(restored.current.trips[0].planning.start, "09:00");
  await act(async () =>
    assert.equal(restored.current.applyDraft("paris", ["row1"]).ok, true),
  );
  assert.equal(restored.current.trips[0].days[0].items[0].must, true);
  assert.equal(
    restored.current.trips[0].days[3].items.some((e) => e.placeId === id),
    true,
  );
  assert.equal(restored.current.applyDraft("paris", ["row1"]).ok, false);
  await restored.close();
});
test("a response received after the planning conditions changed cannot be stored as a fresh draft", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
    },
  };
  const view = await mount(storage);
  const planner = moduleFor("src/planner.ts", storage);
  let c = planner.defaultConditions(view.current.trips[0]);
  await act(async () => view.current.savePlanning("paris", c));
  const snapshot = planner.planningSnapshot(view.current.trips[0]);
  await act(async () =>
    view.current.savePlanning("paris", { ...c, notes: "New user preference" }),
  );
  assert.equal(
    view.current.saveDraft("paris", {
      id: "stale",
      generatedAt: new Date().toISOString(),
      baseSnapshot: snapshot,
      rows: [],
      anchors: [],
      issues: [],
      unplaced: [],
    }).ok,
    false,
  );
  await view.close();
});

test("manual edits persist atomically, can undo immediately and refuse undo over subsequent edits", async () => {
  const storage = {
    raw: null,
    getItem: async () => storage.raw,
    setItem: async (_, v) => {
      storage.raw = v;
    },
  };
  const view = await mount(storage);
  const edit = moduleFor("src/manualEditing.ts", storage);
  const t = view.current.trips[0],
    before = JSON.stringify(t.days);
  // The first Paris stop is MUST and remains locked; move the ordinary bookstore to an empty day.
  const day = t.days.find((d) => d.items.some((e) => !e.must && !e.anchorKey));
  const entry = day.items.find((e) => !e.must && !e.anchorKey);
  const target = t.days.find((d) => !d.items.length);
  const r = edit.moveToDate(t, t.days, entry.id, target.date);
  assert.equal(r.ok, true);
  await act(async () =>
    assert.equal(
      view.current.applyManualEdit(t.id, r.days, edit.editSnapshot(t)).ok,
      true,
    ),
  );
  assert.notEqual(JSON.stringify(view.current.trips[0].days), before);
  assert.equal(view.current.canUndoManualEdit(t.id), true);
  await act(async () =>
    assert.equal(view.current.undoManualEdit(t.id).ok, true),
  );
  assert.equal(JSON.stringify(view.current.trips[0].days), before);
  const again = view.current.trips[0];
  await act(async () =>
    view.current.applyManualEdit(t.id, r.days, edit.editSnapshot(again)),
  );
  await act(async () =>
    view.current.setTag(t.id, target.date, entry.id, "cafe"),
  );
  assert.equal(view.current.undoManualEdit(t.id).ok, false);
  await view.close();
  const restarted = await mount(storage);
  assert.equal(
    restarted.current.trips[0].days
      .find((d) => d.date === target.date)
      .items.find((e) => e.id === entry.id).tag,
    "cafe",
  );
  await restarted.close();
});

test("screen capture sources persist with candidates and old Instagram data still loads", async () => {
  let raw = null;
  const storage = {
    getItem: async () => raw,
    setItem: async (key, value) => {
      raw = value;
    },
  };
  const { createCapturePost } = moduleFor("src/capture.ts", storage);
  const first = await mount(storage);
  let id;
  const post = createCapturePost({
    platform: "xiaohongshu",
    link: "",
    title: "",
    note: "메모",
    pastedText: "",
    kind: "screenshots",
    media: [{ id: "m0", uri: "file:///doc/capture-sources/a/image-0.png" }],
    now: "2026-11-14T00:00:00.000Z",
  });
  await act(async () => {
    id = first.current.create("상하이", "Shanghai", "2026-12-24", "2026-12-27");
    assert.equal(first.current.addCapture(id, post).ok, true);
  });
  await act(async () => {
    const r = first.current.applyCaptureExtraction(id, post.id, {
      ok: true,
      at: "2026-11-14T00:01:00.000Z",
      result: {
        screenText: "豫园",
        candidates: [{ id: "candidate-x", name: "豫园", kind: "screen", confidence: "low", evidence: "豫园" }],
      },
    });
    assert.equal(r.added, 1);
  });
  await first.close();
  const restored = await mount(storage);
  assert.equal(restored.current.loadFailed, false);
  const saved = restored.current.trips.find((t) => t.id === id).inspirations[0];
  assert.equal(saved.platform, "xiaohongshu");
  assert.equal(saved.capture.media[0].uri, "file:///doc/capture-sources/a/image-0.png");
  assert.equal(saved.candidates[0].kind, "screen");
  assert.equal(saved.capture.extraction.status, "done");
  await restored.close();
});
