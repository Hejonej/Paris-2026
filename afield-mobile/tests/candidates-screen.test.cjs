const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { create, act } = require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT = true;
function harness(params, initialRaw = null, options = {}) {
  const cache = new Map();
  let raw = initialRaw;
  const navigation = [];
  const openedUrls = [];
  const headerOptions = {};
  const stackNavigation = {
    setOptions: (options) => Object.assign(headerOptions, options),
  };
  // Trips key keeps the original single-value behaviour; other keys (share inbox) are separate.
  const other = new Map();
  const storage = {
    getItem: async (k) => (k === "afield:sprint2:trips:v1" ? raw : other.get(k) ?? null),
    setItem: async (k, v) => {
      if (k === "afield:sprint2:trips:v1") raw = v;
      else other.set(k, v);
    },
  };
  const native = Object.fromEntries(
    [
      "View",
      "Text",
      "ScrollView",
      "Pressable",
      "Image",
      "TextInput",
      "KeyboardAvoidingView",
    ].map((name) => [name, name]),
  );
  native.Modal = ({ visible, children, ...props }) =>
    visible ? React.createElement("Modal", props, children) : null;
  native.ActivityIndicator = "ActivityIndicator";
  native.InputAccessoryView = "InputAccessoryView";
  // Enough of Animated/PanResponder for swipe rows; gestures are exercised through props.
  native.Animated = {
    Value: class { constructor(v) { this.v = v; } setValue(v) { this.v = v; } stopAnimation() {} interpolate() { return 0; } },
    View: "AnimatedView",
    timing: () => ({ start: (cb) => cb && cb({ finished: true }) }),
    sequence: () => ({ start() {}, stop() {} }),
    loop: () => ({ start() {}, stop() {} }),
  };
  native.PanResponder = { create: (config) => ({ panHandlers: {}, config }) };
  native.FlatList = ({
    data = [],
    renderItem,
    ListHeaderComponent,
    ListFooterComponent,
    ...props
  }) =>
    React.createElement(
      "FlatList",
      props,
      ListHeaderComponent,
      ListFooterComponent,
      ...data.map((item, index) =>
        React.createElement(
          React.Fragment,
          { key: item.id || index },
          renderItem({ item, index }),
        ),
      ),
    );
  native.useWindowDimensions = () => ({
    width: 390,
    height: 844,
    scale: 2,
    fontScale: 1,
  });
  native.Platform = { OS: "ios" };
  native.Keyboard = { addListener: () => ({ remove() {} }), dismiss() {} };
  native.StyleSheet = { create: (x) => x };
  native.Alert = { alert: () => {} };
  native.Share = { share: async (content) => { options.sharedText = content.message; } };
  native.Linking = {
    openURL: async (url) => {
      openedUrls.push(url);
    },
  };
  const router = {
    canGoBack: () => false,
    replace: (target) => navigation.push(target),
    back: () => navigation.push({ back: true }),
    push: (x) => navigation.push(x),
    navigate: (x) => navigation.push(x),
    dismissTo: (x) => navigation.push(x),
    setParams: () => {},
  };
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} };
    cache.set(file, mod);
    const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const resolver = (name) => {
      if (name === "expo-constants")
        return {
          default: {
            expoConfig: {
              hostUri: "localhost:8081",
              extra: { devRoutesToken: "test-bridge-token" },
            },
          },
          __esModule: true,
        };
      if (name === "expo-clipboard")
        return { getStringAsync: async () => options.clipboard || "", setStringAsync: async (v) => { options.copied = v; } };
      if (name === "@react-native-community/datetimepicker")
        return { __esModule: true, default: "TimeWheel", DateTimePickerAndroid: { open() {} } };
      if (name === "expo-haptics")
        return {
          impactAsync: async () => {},
          ImpactFeedbackStyle: { Light: "light" },
        };
      if (name === "expo-image-picker")
        return {
          launchImageLibraryAsync: async () =>
            options.photoResult || { canceled: true },
        };
      if (name === "expo-video-thumbnails")
        return {
          getThumbnailAsync: async (uri, o) => ({
            uri: "file:///cache/thumb-" + o.time + ".jpg",
            width: 720,
            height: 1280,
          }),
        };
      if (name === "expo-image-manipulator")
        return {
          SaveFormat: { JPEG: "jpeg" },
          ImageManipulator: {
            manipulate: () => ({
              resize() {},
              renderAsync: async () => ({
                saveAsync: async () => ({ base64: "AAAA" }),
              }),
            }),
          },
        };
      if (name === "expo-document-picker")
        return {
          getDocumentAsync: async () =>
            options.pickerResult || { canceled: true },
        };
      if (name === "expo-file-system/legacy")
        return {
          documentDirectory: "file:///test-documents/",
          makeDirectoryAsync: async () => {},
          copyAsync: async () => {
            if (options.photoCopyError)
              throw Error("사진을 저장하지 못했어요.");
          },
          readAsStringAsync: async () => {
            if (options.legacyError) throw Error("legacy read error");
            return options.fileText || "";
          },
        };
      if (name === "expo-file-system")
        return {
          File: class {
            size = (options.fileText || "").length;
            async text() {
              if (options.readError) throw Error("read error");
              return options.fileText || "";
            }
          },
        };
      if (name === "@expo/vector-icons") return { Ionicons: "Icon" };
      if (name === "react-native") return native;
      if (name === "react-native-maps") return { __esModule: true, default: "MapView", Marker: "Marker", Polyline: "Polyline" };
      if (name === "react-native-safe-area-context")
        return {
          useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
        };
      if (name === "expo-router")
        return {
          usePathname: () => options.pathname || "",
          Tabs: Object.assign(
            (props) => React.createElement("Tabs", props, props.children),
            { Screen: (props) => React.createElement("TabScreen", props) },
          ),
          useLocalSearchParams: () => options.localParams || params,
          useGlobalSearchParams: () => params,
          useRouter: () => router,
          useNavigation: () => stackNavigation,
          useFocusEffect: (callback) => React.useEffect(callback, [callback]),
          Redirect: (props) => React.createElement("Redirect", props),
        };
      if (name === "@react-native-async-storage/async-storage") return storage;
      if (name.endsWith(".jpg")) return 1;
      if (name.startsWith(".")) {
        const base = path.resolve(path.dirname(file), name);
        return load(
          [".ts", ".tsx"]
            .map((ext) => base + ext)
            .find((f) => fs.existsSync(f)),
        );
      }
      return require(name);
    };
    vm.runInNewContext(source, {
      module: mod,
      exports: mod.exports,
      require: resolver,
      URL,
      fetch: async (url, config) => {
        if (String(url).endsWith("/afield-dev/routes")) {
          if (options.routeFetcher) return options.routeFetcher(url, config);
          const body = JSON.parse(config.body);
          return {
            ok: true,
            json: async () => ({
              provider: "Google Maps",
              retrievedAt: "2026-11-14T00:00:00Z",
              routes: (body.addresses || []).flatMap((from) =>
                body.addresses.flatMap((to) =>
                  body.modes.map((mode) => ({
                    from,
                    to,
                    mode,
                    durationSeconds: 0,
                    distanceMeters: 0,
                    retrievedAt: "2026-11-14T00:00:00Z",
                  })),
                ),
              ),
            }),
          };
        }
        if (options.fetcher) return options.fetcher(url, config);
        throw Error("No test network configured");
      },
      AbortController,
      setTimeout,
      clearTimeout,
      Date: class extends Date {
        constructor(...args) {
          super(...(args.length ? args : ["2026-11-14T00:00:00Z"]));
        }
      },
      Math,
      Set,
    });
    return mod.exports;
  }
  return {
    load,
    get raw() {
      return raw;
    },
    navigation,
    openedUrls,
    headerOptions,
  };
}
function tapText(view, text) {
  let n = view.tree.root.findAll(
    (n) => n.type === "Text" && n.children.includes(text),
  )[0];
  while (n && typeof n.props.onPress !== "function") n = n.parent;
  if (!n) throw Error("No action for " + text);
  return n.props.onPress();
}
function tapLabel(view, label) {
  return view.tree.root
    .findAll((x) => x.props && x.props.accessibilityLabel === label && typeof x.props.onPress === "function")[0]
    .props.onPress();
}
// Place screen: secondary actions sit behind its ··· button.
function openMore(view) {
  // With a single action there is no ···: it is already on the screen.
  return view.tree.root
    .findAll((x) => x.props && x.props.accessibilityLabel === "더 보기" && typeof x.props.onPress === "function")[0]
    ?.props.onPress();
}
async function advancePlanner(view, target) {
  // One-screen planning (decided 12-19): the place list opens from the 장소 row.
  if (words(view.tree).includes("AI로 일정 짜기")) {
    if (target === 1 && !words(view.tree).includes("모두 선택")) await act(async () => tapText(view, "장소"));
    return;
  }
  for (const [index, title] of [
    "저장하고 장소 모으기",
    "저장하고 여행 리듬 정하기",
  ].entries())
    if (index < target && words(view.tree).includes(title))
      await act(async () => tapText(view, title));
}
function words(tree) {
  return JSON.stringify(tree.toJSON());
}
async function mount(h) {
  const { TripProvider, useTrips } = h.load("src/store.tsx");
  const Candidate = h.load(
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  ).default;
  const Detail = h.load("src/app/trip/[tripId]/place/[placeId].tsx").default;
  let store;
  let tree;
  function Watch() {
    store = useTrips();
    return null;
  }
  await act(async () => {
    tree = create(
      React.createElement(
        TripProvider,
        null,
        React.createElement(
          h.load("src/inboxStore.tsx").InboxProvider,
          null,
          React.createElement(Watch),
          React.createElement(
            "CandidateScreen",
            null,
            React.createElement(Candidate),
          ),
          React.createElement("DetailScreen", null, React.createElement(Detail)),
        ),
      ),
    );
  });
  return {
    tree,
    get store() {
      return store;
    },
  };
}
// The words of every Text under a node; a Text inside a Text is listed on its own.
const shownTexts = (node) =>
  node.findAllByType("Text").map((n) => n.children.filter((c) => typeof c === "string").join(""));
for (const arrayParams of [false, true])
  test(`detail save refreshes a mounted candidate tab; array params=${arrayParams}`, async () => {
    const h = harness(
      arrayParams
        ? { tripId: ["paris"], placeId: ["ofr"] }
        : { tripId: "paris", placeId: "ofr" },
    );
    const view = await mount(h);
    const before = JSON.stringify(view.store.trips[0].days);
    assert.ok(words(view.tree).includes("아직 저장한 곳이 없어요"));
    const save = view.tree.root.findAll(
      (x) => x.type === "Text" && x.children.includes("가고 싶은 곳에 저장"),
    )[0].parent;
    await act(async () => save.props.onPress());
    const candidate = view.tree.root.findByType("CandidateScreen");
    assert.ok(
      shownTexts(candidate).includes("Ofr. Paris"),
    );
    assert.equal(view.store.trips[0].candidates.length, 1);
    assert.equal(JSON.stringify(view.store.trips[0].days), before);
    assert.equal(view.store.trips[1].candidates.length, 0);
    const go = view.tree.root.findAll(
      (x) => x.type === "Text" && x.children.includes("가고 싶은 곳 보기 →"),
    )[0].parent;
    await act(async () => go.props.onPress());
    assert.equal(h.navigation[0].params.tripId, "paris");
    assert.ok(h.navigation[0].pathname.endsWith("/(tabs)/candidates"));
    await act(async () => view.tree.unmount());
    const restored = await mount(
      harness({ tripId: "paris", placeId: "ofr" }, h.raw),
    );
    assert.ok(
      shownTexts(restored.tree.root.findByType("CandidateScreen")).includes("Ofr. Paris"),
    );
    await act(async () => restored.tree.unmount());
  });
test("an unknown trip cannot report a successful candidate save", async () => {
  const h = harness({ tripId: "paris", placeId: "ofr" });
  const view = await mount(h);
  let result;
  await act(async () => {
    result = view.store.saveCandidate("missing-trip", "ofr");
  });
  assert.equal(result.ok, false);
  assert.equal(view.store.trips[0].candidates.length, 0);
  await act(async () => view.tree.unmount());
});

async function mountEditor(h) {
  const { TripProvider, useTrips } = h.load("src/store.tsx");
  const Editor = h.load("src/app/trip/[tripId]/edit.tsx").default;
  let store;
  let tree;
  function Watch() {
    store = useTrips();
    return null;
  }
  await act(async () => {
    tree = create(
      React.createElement(
        TripProvider,
        null,
        React.createElement(Watch),
        React.createElement(Editor),
      ),
    );
  });
  return {
    tree,
    get store() {
      return store;
    },
  };
}
test("edit form saves new dates for an undated trip and returns to its source", async () => {
  const h = harness({ tripId: "berlin" });
  const view = await mountEditor(h);
  await act(async () => {
    view.tree.root
      .findAll(
        (n) => typeof n.type === "function" && n.type.name === "DateField",
      )
      .find((n) => n.props.label === "시작일")
      .props.onChange("2026-12-01");
    view.tree.root
      .findAll(
        (n) => typeof n.type === "function" && n.type.name === "DateField",
      )
      .find((n) => n.props.label === "종료일")
      .props.onChange("2026-12-03");
  });
  const button = view.tree.root.findAll(
    (n) => n.type === "Text" && n.children.includes("변경사항 저장"),
  )[0].parent;
  assert.equal(button.props.disabled, false);
  await act(async () => button.props.onPress());
  assert.equal(view.store.trips[1].days.length, 3);
  assert.equal(h.navigation[0].back, true);
  await act(async () => view.tree.unmount());
});
test("edit form blocks removing scheduled dates and stays open", async () => {
  const h = harness({ tripId: "paris" });
  const view = await mountEditor(h);
  const before = JSON.stringify(view.store.trips);
  await act(async () => {
    view.tree.root
      .findAll(
        (n) => typeof n.type === "function" && n.type.name === "DateField",
      )
      .find((n) => n.props.label === "시작일")
      .props.onChange("2026-11-14");
  });
  const button = view.tree.root.findAll(
    (n) => n.type === "Text" && n.children.includes("변경사항 저장"),
  )[0].parent;
  await act(async () => button.props.onPress());
  assert.equal(JSON.stringify(view.store.trips), before);
  assert.equal(h.navigation.length, 0);
  assert.ok(words(view.tree).includes("기존 일정이 있어요"));
  await act(async () => view.tree.unmount());
});

// Schedule stops start folded: open every stop so its notes, buttons and moves render.
async function unfold(view) {
  for (let i = 0; i < 200; i++) {
    const next = view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" &&
        typeof n.props.accessibilityLabel === "string" &&
        / 자세히 보기$/.test(n.props.accessibilityLabel) &&
        !/다음 (이동|장소까지) 자세히 보기$/.test(n.props.accessibilityLabel) &&
        n.props.accessibilityState?.expanded === false,
    )[0];
    if (!next) return;
    await act(async () => next.props.onPress());
  }
}
async function mountScreen(h, file) {
  const { TripProvider, useTrips } = h.load("src/store.tsx");
  const { InboxProvider, useInbox } = h.load("src/inboxStore.tsx");
  const Screen = h.load(file).default;
  let store;
  let inbox;
  let tree;
  function Watch() {
    store = useTrips();
    inbox = useInbox();
    return null;
  }
  await act(async () => {
    tree = create(
      React.createElement(
        TripProvider,
        null,
        React.createElement(
          InboxProvider,
          null,
          React.createElement(Watch),
          React.createElement(Screen),
        ),
      ),
    );
  });
  return {
    tree,
    get store() {
      return store;
    },
    get inbox() {
      return inbox;
    },
  };
}
test("timeline defaults to walking and opens a selected mode with fixed endpoints", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await unfold(view);
  assert.ok(
    words(view.tree).includes("독립서점 방문에서 방문할 곳을 선택해 주세요."),
  );
  assert.equal(h.openedUrls.length, 0);
  await act(async () => {
    view.store.bindLocation("paris", "2026-11-12", "original-1", {
      label: "시작점",
      query: "Square du Temple, Paris",
      description: "산책 시작",
    });
    view.store.bindLocation("paris", "2026-11-12", "original-2", {
      label: "Ofr",
      query: "Ofr Paris bookstore",
      description: "책 구경",
    });
  });
  let route = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel ===
        "Le Marais 탐색에서 독립서점 방문까지 도보 경로 찾기",
  )[0];
  assert.ok(route);
  const transit = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel ===
        "Le Marais 탐색에서 독립서점 방문까지 대중교통",
  )[0];
  await act(async () => transit.props.onPress());
  route = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel ===
        "Le Marais 탐색에서 독립서점 방문까지 대중교통 경로 찾기",
  )[0];
  await act(async () => route.props.onPress());
  const url = new URL(h.openedUrls[0]);
  assert.equal(url.searchParams.get("origin"), "Square du Temple, Paris");
  assert.equal(url.searchParams.get("destination"), "Ofr Paris bookstore");
  assert.equal(url.searchParams.get("travelmode"), "transit");
  assert.equal(view.store.trips[0].days[0].items[0].must, true);
  await act(async () => view.tree.unmount());
});
test("entry editor binds a selected place without replacing the user schedule name", async () => {
  const h = harness({
    tripId: "paris",
    date: "2026-11-12",
    entryId: "original-1",
  });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/entry/[entryId].tsx",
  );
  const place = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.findAll(
        (x) => x.type === "Text" && x.children.join("").includes("Ofr. Paris"),
      ).length,
  )[0];
  await act(async () => place.props.onPress());
  const save = view.tree.root.findAll(
    (n) => n.type === "Text" && n.children.includes("이 일정에 장소 연결"),
  )[0].parent;
  await act(async () => save.props.onPress());
  const entry = view.store.trips[0].days[0].items[0];
  assert.equal(entry.name, "Le Marais 탐색");
  assert.equal(entry.must, true);
  assert.equal(entry.location.placeId, "ofr");
  assert.equal(h.navigation[0].params.updatedEntry, "original-1");
  await act(async () => view.tree.unmount());
});
test("detail back button has a trip-home fallback when opened without history", async () => {
  const h = harness({ tripId: "paris" });
  const Back = h.load("src/back.tsx").DetailBack;
  let tree;
  await act(async () => {
    tree = create(React.createElement(Back));
  });
  await act(async () => tree.root.findByType("Pressable").props.onPress());
  assert.equal(h.navigation[0].pathname, "/trip/[tripId]");
  assert.equal(h.navigation[0].params.tripId, "paris");
  await act(async () => tree.unmount());
});

test("calendar modal returns an actual selected day and leaves cancel unchanged", async () => {
  const h = harness({});
  const DateField = h.load("src/tripFields.tsx").DateField;
  const selected = [];
  let tree;
  await act(async () => {
    tree = create(
      React.createElement(DateField, {
        label: "시작일",
        value: "2026-11-12",
        onChange: (v) => selected.push(v),
      }),
    );
  });
  assert.equal(tree.root.findAllByType("Modal").length, 0);
  await act(async () =>
    tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          n.props.accessibilityLabel === "시작일 달력 열기",
      )[0]
      .props.onPress(),
  );
  assert.equal(tree.root.findAllByType("Modal").length, 1);
  await act(async () =>
    tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" && n.props.accessibilityLabel === "2026-11-15",
      )[0]
      .props.onPress(),
  );
  assert.deepEqual(selected, ["2026-11-15"]);
  assert.equal(tree.root.findAllByType("Modal").length, 0);
  await act(async () => tree.unmount());
});
const pickCity = async (view, text, label) => {
  await act(async () => view.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "도시").props.onChangeText(text));
  await act(async () => tapLabel(view, label));
};
test("a city alone starts a trip; its name and a period over 31 days are set right there", async () => {
  const h = harness({});
  const view = await mountScreen(h, "src/app/new-trip.tsx");
  assert.ok(words(view.tree).includes("여행은 어떻게 시작됐나요?"));
  await act(async () => tapLabel(view, "가고 싶은 곳이 있어요, 도시 하나만 고르기"));
  await pickCity(view, "파리", "Paris, France 선택");
  const made = () => view.store.trips.find((t) => t.id.startsWith("trip-"));
  assert.deepEqual([made().name, made().city, made().country, made().start], ["파리 여행", "Paris", "France", ""]);
  const name = view.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "여행 이름");
  await act(async () => name.props.onChangeText("긴 여행"));
  await act(async () => view.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "여행 이름").props.onBlur());
  await act(async () => tapLabel(view, "여행 날짜 고르기, 나중에 정해도 돼요"));
  const now = new Date("2026-11-14T00:00:00Z");
  const iso = (m) => { const d = new Date(now.getFullYear(), now.getMonth() + m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };
  await act(async () => tapLabel(view, "다음 달"));
  await act(async () => tapLabel(view, iso(1)));
  await act(async () => tapLabel(view, "다음 달"));
  await act(async () => tapLabel(view, "다음 달"));
  await act(async () => tapLabel(view, iso(3)));
  await act(async () => tapText(view, "완료"));
  assert.equal(made().name, "긴 여행");
  assert.deepEqual([made().start, made().end], [iso(1), iso(3)]);
  assert.ok(made().days.length > 31);
  await act(async () => tapText(view, "여행 홈으로"));
  assert.equal(h.navigation.at(-1).params.tripId, made().id);
  await act(async () => view.tree.unmount());
});
test("going back from a trip just made by city picks again without leaving a stray trip", async () => {
  const h = harness({ way: "city" });
  const view = await mountScreen(h, "src/app/new-trip.tsx");
  const count = view.store.trips.length;
  await pickCity(view, "도쿄", "Tokyo, Japan 선택");
  assert.equal(view.store.trips.length, count + 1);
  await act(async () => tapLabel(view, "이전 단계"));
  assert.equal(view.store.trips.length, count);
  assert.equal(view.store.deletedTrips.length, 0);
  await act(async () => view.tree.unmount());
});
test("with nothing decided no trip is made: 새로운 여행 leads to collecting places", async () => {
  const h = harness({});
  const view = await mountScreen(h, "src/app/new-trip.tsx");
  const count = view.store.trips.length;
  await act(async () => tapLabel(view, "아직 정해진 건 없어요, 장소부터 모아 보기"));
  assert.equal(h.navigation.at(-1), "/inbox");
  assert.equal(view.store.trips.length, count);
  await act(async () => view.tree.unmount());
});
test("a pasted booking is shown first and becomes a trip with dates, stays and flights only after 맞아요", async () => {
  const h = harness({ way: "booked" }, null, {
    clipboard: ["2026년 12월 18일", "TW501", "21:40 ICN 인천국제공항", "12월 19일", "10:15 SYD 시드니", "2026년 12월 30일", "MU744", "09:20 SYD 시드니", "16:50 PVG 상하이", "2027년 1월 2일", "MU5041", "01:30 PVG 상하이", "04:30 ICN 인천국제공항"].join("\n"),
  });
  const view = await mountScreen(h, "src/app/new-trip.tsx");
  const count = view.store.trips.length;
  await act(async () => tapText(view, "복사한 예약 내역 붙여넣기"));
  assert.ok(words(view.tree).includes("이게 맞나요?"));
  assert.equal(view.store.trips.length, count);
  await act(async () => tapText(view, "맞아요, 여행 만들기"));
  const trip = view.store.trips.at(-1);
  assert.equal(view.store.trips.length, count + 1);
  assert.deepEqual([trip.name, trip.start, trip.end], ["시드니 여행", "2026-12-18", "2027-01-02"]);
  assert.equal(JSON.stringify(trip.segments.map((s) => s.city)), '["Sydney","Shanghai"]');
  assert.equal(JSON.stringify(trip.planning.flights.map((f) => f.kind)), '["arrival","transfer","departure"]');
  await act(async () => tapText(view, "숙소 넣기"));
  assert.equal(h.navigation.at(-1).params.focus, "stays");
  await act(async () => view.tree.unmount());
});
test("a new trip offers places saved before, connects them on a tap and takes that back", async () => {
  const seed = harness({}).load("src/data.ts").trips;
  const lune = { id: "imported-lune", name: "Lune", category: "", area: "", description: "", image: "", query: "Lune", sourcePostIds: [], address: "1 Rue, Berlin", matchStatus: "confirmed" };
  const raw = JSON.stringify(seed.map((t) => (t.id === "berlin" ? { ...t, candidates: ["imported-lune"], importedPlaces: [lune] } : t)));
  const h = harness({ way: "city" }, raw);
  const view = await mountScreen(h, "src/app/new-trip.tsx");
  await pickCity(view, "베를린", "Berlin, Germany 선택");
  const made = () => view.store.trips.at(-1);
  assert.equal(made().candidates.length, 0);
  assert.ok(words(view.tree).includes("저장해 둔 베를린 장소가 1곳 있어요"));
  await act(async () => tapText(view, "1곳 연결하기"));
  assert.equal(made().importedPlaces[0].matchStatus, "confirmed");
  assert.equal(made().candidates.length, 1);
  await act(async () => tapLabel(view, "장소 연결 되돌리기"));
  assert.equal(made().candidates.length, 0);
  assert.equal(view.store.trips.find((t) => t.id === "berlin").candidates.length, 1);
  await act(async () => view.tree.unmount());
});
test("cancelled and malformed JSON picking do not mutate existing trips", async () => {
  for (const options of [
    { pickerResult: { canceled: true } },
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "bad.json", uri: "file://mock" }],
      },
      fileText: "{broken",
    },
  ]) {
    const h = harness({ tripId: "paris" }, null, options);
    const view = await mountScreen(h, "src/app/trip/[tripId]/instagram.tsx");
    const before = JSON.stringify(view.store.trips);
    await act(async () =>
      view.tree.root
        .findAll(
          (n) => n.type === "Text" && n.children.includes("JSON 파일 선택"),
        )[0]
        .parent.props.onPress(),
    );
    assert.equal(JSON.stringify(view.store.trips), before);
    assert.equal(h.navigation.length, 0);
    await act(async () => view.tree.unmount());
  }
});
test("JSON screen imports only on approval and exposes imported posts after restart", async () => {
  const options = {
    pickerResult: {
      canceled: false,
      assets: [{ name: "saved.json", uri: "file://mock" }],
    },
    fileText: JSON.stringify([
      {
        name: "서점 저장",
        url: "https://instagram.com/p/TestImport01/",
        caption: "Ofr. Paris",
      },
    ]),
  };
  const h = harness({ tripId: "paris" }, null, options);
  const view = await mountScreen(h, "src/app/trip/[tripId]/instagram.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  await act(async () =>
    view.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("JSON 파일 선택"),
      )[0]
      .parent.props.onPress(),
  );
  assert.ok(words(view.tree).includes("서점 저장"));
  assert.equal(view.store.trips[0].inspirations, undefined);
  const apply = view.tree.root.findAll(
    (n) =>
      n.type === "Text" && n.children.includes("선택한 1개 게시물 가져오기"),
  )[0].parent;
  await act(async () => apply.props.onPress());
  assert.equal(view.store.trips[0].inspirations.length, 1);
  assert.equal(view.store.trips[0].candidates.length, 0);
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  const postId = view.store.trips[0].inspirations[0].id;
  await act(async () => view.tree.unmount());
  const next = harness({ tripId: "paris", postId }, h.raw);
  const reviewed = await mountScreen(
    next,
    "src/app/trip/[tripId]/inspiration/[postId].tsx",
  );
  const checkbox = reviewed.tree.root.findAll(
    (n) => n.type === "Pressable" && n.props.accessibilityRole === "checkbox",
  )[0];
  await act(async () => checkbox.props.onPress());
  await act(async () =>
    reviewed.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("저장하고 주소 확인 →"),
      )[0]
      .parent.props.onPress(),
  );
  const trip = reviewed.store.trips[0];
  assert.equal(trip.importedPlaces.length, 1);
  assert.equal(trip.importedPlaces[0].matchStatus, "needs_confirmation");
  assert.equal(trip.importedPlaces[0].sourcePostIds[0], postId);
  assert.equal(JSON.stringify(trip.days), before);
  await act(async () => reviewed.tree.unmount());
  const candidates = await mountScreen(
    harness({ tripId: "paris", section: "inspiration", postFilter: "all" }, next.raw),
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  assert.ok(words(candidates.tree).includes("서점 저장"));
  await act(async () =>
    candidates.tree.root
      .findAll((n) => n.type === "Text" && n.children.includes("가고 싶은 곳"))[0]
      .parent.props.onPress(),
  );
  assert.ok(words(candidates.tree).includes("Ofr. Paris"));
  await act(async () => candidates.tree.unmount());
});

test("an imported candidate requires explicit location confirmation before scheduling", async () => {
  const h = harness({ tripId: "paris", placeId: "pending-import" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/place/[placeId].tsx",
  );
  await act(async () => {
    view.store.importInstagram("paris", [
      {
        id: "source",
        name: "원본",
        url: "https://instagram.com/p/ManualPlaceTest/",
        caption: "Cafe Example",
        owner: "",
        username: "",
        collection: "Paris",
        category: "맛집·카페",
        candidates: [
          {
            id: "cafe",
            name: "Cafe Example",
            kind: "caption",
            confidence: "medium",
          },
        ],
      },
    ]);
  });
  const post = view.store.trips[0].inspirations[0];
  await act(async () =>
    view.store.confirmInstagram("paris", [
      { postId: post.id, candidateId: "cafe" },
    ]),
  );
  const target = view.store.trips[0].importedPlaces[0];
  const raw = h.raw;
  await act(async () => view.tree.unmount());
  const detail = await mountScreen(
    harness({ tripId: "paris", placeId: target.id }, raw),
    "src/app/trip/[tripId]/place/[placeId].tsx",
  );
  assert.equal(
    detail.tree.root.findAll(
      (n) =>
        n.type === "Text" && n.children.includes("이 날 일정에 추가"),
    ).length,
    0,
  );
  await act(async () => tapText(detail, "검색에 없으면 주소 직접 입력"));
  await act(async () =>
    detail.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "확인할 지도 검색어")
      .props.onChangeText("Exact Street, Paris"),
  );
  await act(async () =>
    detail.tree.root
      .findAll(
        (n) =>
          n.type === "Text" &&
          n.children.includes("이 주소로 확인"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(
    detail.store.trips[0].importedPlaces[0].matchStatus,
    "confirmed",
  );
  assert.equal(detail.store.trips[0].days[0].items.length, 2);
  assert.equal(
    detail.tree.root.findAll(
      (n) =>
        n.type === "Text" && n.children.includes("이 날 일정에 추가"),
    ).length,
    0,
  );
  await act(async () => tapText(detail, "일정에 넣기"));
  await act(async () => tapText(detail, "날짜를 직접 고를게요"));
  await act(async () =>
    detail.tree.root
      .findAll(
        (n) =>
          n.type === "Text" &&
          n.children.includes("이 날 일정에 추가"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(detail.store.trips[0].days[0].items[0].must, true);
  const day = detail.store.trips[0].days.find((d) => d.items.some((i) => i.placeId === target.id));
  assert.equal(
    day.items.find((i) => i.placeId === target.id).location.query,
    "Exact Street, Paris",
  );
  await act(async () => detail.tree.unmount());
});

test("13th museum offers current-location directions and the following walk starts there without an ambiguous prompt", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-13" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await unfold(view);
  const nakedText = [];
  function checkText(node, inText = false) {
    if (Array.isArray(node)) return node.forEach((n) => checkText(n, inText));
    if (node === null || node === undefined) return;
    if (typeof node === "string" || typeof node === "number") {
      if (!inText) nakedText.push(node);
      return;
    }
    (node.children || []).forEach((n) =>
      checkText(n, inText || node.type === "Text"),
    );
  }
  checkText(view.tree.toJSON());
  assert.deepEqual(nakedText, [], "native layout must wrap all text in Text");
  assert.equal(words(view.tree).includes("장소 지정하기"), false);
  assert.ok(words(view.tree).includes("별도 이동 없이 시작할 수 있어요"));
  const route = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "Musée Carnavalet 현재 위치에서 경로 찾기",
  )[0];
  assert.ok(route);
  await act(async () => route.props.onPress());
  const url = new URL(h.openedUrls[0]);
  assert.equal(url.searchParams.get("origin"), null);
  assert.equal(url.searchParams.get("destination"), "Musee Carnavalet Paris");
  assert.equal(view.store.trips[0].days[1].items[1].location, undefined);
  await act(async () => view.tree.unmount());
});
test("changing a next stop updates the walk-start recommendation while leaving original MUST untouched", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await unfold(view);
  assert.ok(words(view.tree).includes("Place des Vosges"));
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", "original-2", {
      label: "Ofr. Paris",
      query: "Ofr Paris bookstore",
      description: "서점",
      placeId: "ofr",
    }),
  );
  assert.ok(words(view.tree).includes("Square du Temple"));
  const route = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "Le Marais 탐색 현재 위치에서 경로 찾기",
  )[0];
  await act(async () => route.props.onPress());
  assert.ok(
    new URL(h.openedUrls[0]).searchParams
      .get("destination")
      .includes("64 Rue de Bretagne"),
  );
  const entry = view.store.trips[0].days[0].items[0];
  assert.equal(entry.name, "Le Marais 탐색");
  assert.equal(entry.must, true);
  assert.equal(entry.location, undefined);
  await act(async () => view.tree.unmount());
});
test("activity badge opens choices and persists the user selection in the schedule", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const badge = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "Le Marais 탐색 분류: 관광",
  )[0];
  await act(async () => badge.props.onPress());
  const choice = view.tree.root
    .findByType("Modal")
    .findAll(
      (n) => n.type === "Text" && n.children.includes("카페/디저트"),
    )[0].parent;
  await act(async () => choice.props.onPress());
  assert.equal(view.store.trips[0].days[0].items[0].tag, "cafe");
  assert.equal(view.tree.root.findAllByType("Modal").length, 0);
  assert.ok(
    view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" &&
        n.props.accessibilityLabel === "Le Marais 탐색 분류: 카페/디저트",
    ).length,
  );
  await act(async () => view.tree.unmount());
});

test("custom tag entry updates the schedule and returns to its larger button", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris", date: "2026-11-12" }),
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const badge = view.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "Le Marais 탐색 분류: 관광",
  )[0];
  assert.ok(
    badge.props.style.minHeight +
      badge.props.hitSlop.top +
      badge.props.hitSlop.bottom >=
      44,
  );
  await act(async () => badge.props.onPress());
  const input = view.tree.root
    .findAllByType("TextInput")
    .find((n) => n.props.accessibilityLabel === "직접 입력할 태그");
  await act(async () => input.props.onChangeText("  빈티지  "));
  await act(async () =>
    view.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("내 태그 저장"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(view.store.trips[0].days[0].items[0].customTag, "빈티지");
  assert.ok(
    view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" &&
        n.props.accessibilityLabel === "Le Marais 탐색 분류: 빈티지",
    ).length,
  );
  await act(async () => view.tree.unmount());
});
test("home focuses on saved places and keeps examples and import off a populated home", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris" }),
    "src/app/trip/[tripId]/(tabs)/index.tsx",
  );
  assert.ok(words(view.tree).includes("가고 싶은 장소 모으기"));
  await act(async () => view.store.saveCandidate("paris", "ofr"));
  assert.ok(words(view.tree).includes("저장한 곳 모아보기"));
  assert.equal(words(view.tree).includes("이번 여행의 발견"), false);
  assert.equal(words(view.tree).includes("가고 싶은 장소 모으기"), false);
  await act(async () => view.tree.unmount());
});
test("selected next stop explains the actual preceding recommended start", async () => {
  const h = harness({
    tripId: "paris",
    date: "2026-11-12",
    updatedEntry: "original-2",
  });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", "original-2", {
      label: "Ofr.",
      query: "Ofr Paris",
      description: "서점",
      placeId: "ofr",
    }),
  );
  assert.ok(words(view.tree).includes("앞 산책은 Square du Temple"));
  await act(async () => view.tree.unmount());
});

test("the Instagram guide stays with the import screen", async () => {
  const h = harness({ tripId: "paris" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/instagram.tsx");
  await act(async () => tapText(view, "Instagram 가져오기 가이드"));
  assert.equal(view.tree.root.findAllByType("Modal").length, 1);
  for (let i = 0; i < 3; i++) await act(async () => tapText(view, "다음"));
  assert.ok(words(view.tree).includes("압축을 풀고 JSON"));
  await act(async () => tapText(view, "가이드 닫기"));
  assert.equal(view.tree.root.findAllByType("Modal").length, 0);
  await act(async () => view.tree.unmount());
});
test("the first screen opens a trip, today's plan while travelling, and keeps management behind ···", async () => {
  const seed = harness({}).load("src/data.ts").trips;
  const d = new Date("2026-11-14T00:00:00Z");
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = { ...seed[1], id: "now", name: "지금 여행", start: today, end: today, days: [{ date: today, items: [{ id: "x", time: "10:00", name: "Higher Ground" }] }] };
  const h = harness({}, JSON.stringify([...seed, now]));
  const view = await mountScreen(h, "src/app/chapters.tsx");
  await act(async () => tapLabel(view, "오늘 이어가기, 다음은 Higher Ground"));
  assert.equal(JSON.stringify(h.navigation.at(-1)), JSON.stringify({ pathname: "/trip/[tripId]/itinerary", params: { tripId: "now", date: today } }));
  await act(async () => tapLabel(view, "지금 여행, 여행 중 · 1일째, 여행 열기"));
  assert.equal(h.navigation.at(-1).params.tripId, "now");
  await act(async () => tapLabel(view, "새 여행"));
  assert.equal(h.navigation.at(-1), "/new-trip");
  assert.equal(words(view.tree).includes("백업"), false);
  await act(async () => tapLabel(view, "더 보기"));
  await act(async () => tapLabel(view, "여행 관리"));
  assert.equal(h.navigation.at(-1), "/manage-trips");
  await act(async () => view.tree.unmount());
});
test("with no trips the first screen asks how the trip started and saves a copied link right away", async () => {
  const h = harness({}, "[]", { clipboard: "https://www.instagram.com/p/ABC123/" });
  const view = await mountScreen(h, "src/app/chapters.tsx");
  assert.ok(words(view.tree).includes("여행은 어떻게 시작됐나요?"));
  await act(async () => tapLabel(view, "링크 붙여넣기"));
  assert.equal(view.inbox.state.items.length, 1);
  assert.equal(h.navigation.at(-1).pathname, "/inbox/[itemId]");
  await act(async () => tapLabel(view, "이미 예약했어요, 항공권 캡처로 여행 만들기"));
  assert.equal(h.navigation.at(-1).params.way, "booked");
  await act(async () => view.tree.unmount());
});
test("trip management selects without opening, confirms bulk delete, and restores trips", async () => {
  const h = harness({});
  const view = await mountScreen(h, "src/app/manage-trips.tsx");
  const trips = [...view.store.trips];
  await act(async () => tapText(view, "선택"));
  await act(async () => tapLabel(view, `${trips[0].name} 선택`));
  await act(async () => tapLabel(view, `${trips[1].name} 선택`));
  assert.equal(h.navigation.length, 0);
  await act(async () => tapLabel(view, "선택한 2개 여행 삭제"));
  await act(async () => tapText(view, "취소"));
  assert.equal(view.store.trips.length, trips.length);
  await act(async () => tapLabel(view, "선택한 2개 여행 삭제"));
  await act(async () => tapText(view, "선택한 여행 삭제"));
  assert.equal(view.store.trips.length, trips.length - 2);
  assert.equal(view.store.deletedTrips.length, 2);
  await act(async () => tapLabel(view, `${trips[0].name} 복원`));
  assert.ok(view.store.trips.some((t) => t.id === trips[0].id));
  await act(async () => view.tree.unmount());
});
test("trip management selects all, clears the selection on 완료, and opens one trip to edit", async () => {
  const h = harness({});
  const view = await mountScreen(h, "src/app/manage-trips.tsx");
  const trip = view.store.trips[0];
  const checks = () => view.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityRole === "checkbox").map((n) => n.props.accessibilityState.checked);
  await act(async () => tapText(view, "선택"));
  await act(async () => tapText(view, "전체 선택"));
  assert.ok(checks().length && checks().every(Boolean));
  await act(async () => tapText(view, "완료"));
  await act(async () => tapText(view, "선택"));
  assert.equal(checks().some(Boolean), false);
  await act(async () => tapText(view, "완료"));
  await act(async () => tapLabel(view, `${trip.name} 정보 수정`));
  assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]/edit");
  assert.equal(h.navigation.at(-1).params.tripId, trip.id);
  await act(async () => view.tree.unmount());
});
test("file import recovers from native reading failure and explains unsupported export files", async () => {
  for (const options of [
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "saved.json", uri: "file://mock" }],
      },
      readError: true,
      fileText: JSON.stringify([
        { url: "https://instagram.com/p/Fallback01/" },
      ]),
    },
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "download.zip", uri: "file://mock" }],
      },
      expected: "ZIP 압축 파일",
    },
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "saved.html", uri: "file://mock" }],
      },
      expected: "HTML 형식",
    },
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "saved.json", uri: "file://mock" }],
      },
      readError: true,
      legacyError: true,
      expected: "기기에서 읽지 못했어요",
    },
    {
      pickerResult: {
        canceled: false,
        assets: [{ name: "collections.json", uri: "file://mock" }],
      },
      fileText: JSON.stringify({ collections: [{ name: "Sydney" }] }),
      expected: "컬렉션 이름만 든 목록",
    },
  ]) {
    const h = harness({ tripId: "paris" }, null, options);
    const view = await mountScreen(h, "src/app/trip/[tripId]/instagram.tsx");
    const before = JSON.stringify(view.store.trips);
    await act(async () =>
      view.tree.root
        .findAll(
          (n) => n.type === "Text" && n.children.includes("JSON 파일 선택"),
        )[0]
        .parent.props.onPress(),
    );
    assert.ok(
      words(view.tree).includes(options.expected || "개 발견"),
      words(view.tree),
    );
    assert.equal(JSON.stringify(view.store.trips), before);
    await act(async () => view.tree.unmount());
  }
});

test("manual place entry goes directly to location confirmation without silently scheduling", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(
    seed,
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  await act(async () =>
    base.store.importInstagram("paris", [
      {
        id: "manual-source",
        url: "https://www.instagram.com/p/ManualFlow01/",
        name: "A saved post",
        caption: "",
        owner: "",
        username: "",
        collection: "Test",
        category: "기타",
        candidates: [],
      },
    ]),
  );
  const postId = base.store.trips[0].inspirations[0].id;
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const h = harness({ tripId: "paris", postId }, raw);
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/inspiration/[postId].tsx",
  );
  const before = JSON.stringify(view.store.trips[0].days);
  await act(async () =>
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "게시물의 장소 이름")
      .props.onChangeText("Test Cafe"),
  );
  await act(async () =>
    view.tree.root
      .findAll(
        (n) =>
          n.type === "Text" &&
          n.children.includes("이 이름으로 저장하고 주소 확인"),
      )[0]
      .parent.props.onPress(),
  );
  const p = view.store.trips[0].importedPlaces[0];
  assert.equal(p.name, "Test Cafe");
  assert.equal(p.matchStatus, "needs_confirmation");
  assert.equal(h.navigation.at(-1).params.placeId, p.id);
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await act(async () => view.tree.unmount());
  const detail = await mountScreen(
    harness({ tripId: "paris", placeId: p.id }, h.raw),
    "src/app/trip/[tripId]/place/[placeId].tsx",
  );
  // In-app search comes first; typing an address is the fallback behind a link.
  assert.ok(words(detail.tree).includes("이름으로 주소 검색"));
  assert.equal(words(detail.tree).includes("언제 방문할까요?"), false);
  await act(async () => tapText(detail, "검색에 없으면 주소 직접 입력"));
  await act(async () =>
    detail.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "확인할 지도 검색어")
      .props.onChangeText("Test Cafe, Test Street, Paris"),
  );
  await act(async () =>
    detail.tree.root
      .findAll(
        (n) =>
          n.type === "Text" &&
          n.children.includes("이 주소로 확인"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(words(detail.tree).includes("언제 방문할까요?"), false);
  await act(async () => tapText(detail, "일정에 넣기"));
  assert.equal(words(detail.tree).includes("언제 방문할까요?"), true);
  assert.equal(
    detail.tree.root
      .findAllByType("TextInput")
      .some((n) => n.props.accessibilityLabel === "확인할 지도 검색어"),
    false,
  );
  assert.equal(JSON.stringify(detail.store.trips[0].days), before);
  await act(async () => detail.tree.unmount());
});

test("imported-post landing makes choosing a place primary and skips already reviewed posts", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(
    seed,
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  await act(async () =>
    base.store.importInstagram("paris", [
      {
        id: "first",
        url: "https://instagram.com/p/OldLanding01/",
        name: "Old reviewed post",
        caption: "Old Cafe",
        owner: "",
        username: "",
        collection: "Test",
        category: "기타",
        candidates: [
          {
            id: "old-place",
            name: "Old Cafe",
            kind: "manual",
            confidence: "medium",
          },
        ],
      },
      {
        id: "second",
        url: "https://instagram.com/p/NewLanding01/",
        name: "New post to review",
        caption: "",
        owner: "",
        username: "",
        collection: "Test",
        category: "기타",
        candidates: [],
      },
    ]),
  );
  const [oldPost, newPost] = base.store.trips[0].inspirations;
  await act(async () =>
    base.store.confirmInstagram("paris", [
      { postId: oldPost.id, candidateId: "old-place" },
    ]),
  );
  const placeId = base.store.trips[0].importedPlaces[0].id;
  await act(async () => {
    base.store.confirmPlace("paris", placeId, {
      name: "Old Cafe",
      query: "Old Cafe, Paris",
      address: "Test Address",
    });
    base.store.place("paris", placeId, "Old Cafe", "2026-11-14", "11:00");
  });
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const h = harness(
    { tripId: "paris", section: "inspiration", startPost: oldPost.id },
    raw,
  );
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  assert.ok(words(view.tree).includes("게시물을 가져왔어요"));
  const primary = view.tree.root.findAll(
    (n) =>
      n.type === "Text" && n.children.includes("이어서 보기 →"),
  )[0];
  assert.ok(primary);
  await act(async () => primary.parent.props.onPress());
  assert.equal(h.navigation.at(-1).params.postId, newPost.id);
  assert.equal(h.navigation.at(-1).params.review, "1");
  await act(async () => tapLabel(view, "장소 가져오기·추가"));
  assert.ok(words(view.tree).includes("다른 Instagram JSON 가져오기"));
  await act(async () => view.tree.unmount());
});

test("ten imported posts resume as nine remaining after one is scheduled, while all stays available", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(
    seed,
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  await act(async () =>
    base.store.importInstagram(
      "paris",
      Array.from({ length: 10 }, (_, i) => ({
        id: `source${i}`,
        url: `https://instagram.com/p/Progress${i}/`,
        name: `Test post ${i}`,
        caption: `Test Cafe ${i}`,
        owner: "",
        username: "",
        collection: "Test",
        category: "카페",
        candidates: [
          {
            id: `candidate${i}`,
            name: `Test Cafe ${i}`,
            kind: "manual",
            confidence: "medium",
          },
        ],
      })),
    ),
  );
  const post = base.store.trips[0].inspirations[0];
  await act(async () =>
    base.store.confirmInstagram("paris", [
      { postId: post.id, candidateId: post.candidates[0].id },
    ]),
  );
  const place = base.store.trips[0].importedPlaces[0];
  // Saving alone leaves all ten posts pending.
  const progress = seed.load("src/inspirationProgress.ts").inspirationProgress;
  assert.equal(progress(base.store.trips[0]).pendingPosts.length, 10);
  await act(async () =>
    base.store.confirmPlace("paris", place.id, {
      name: place.name,
      query: "Test Cafe, Paris",
      address: "Test Street",
    }),
  );
  assert.equal(progress(base.store.trips[0]).pendingPosts.length, 10);
  await act(async () =>
    base.store.place("paris", place.id, place.name, "2026-11-14", "11:00"),
  );
  assert.equal(progress(base.store.trips[0]).pendingPosts.length, 9);
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const h = harness(
    { tripId: "paris", date: "2026-11-14", addedPlace: place.id },
    raw,
  );
  const itinerary = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await act(async () =>
    itinerary.tree.root
      .findAll(
        (n) => n.type === "Pressable" && n.props.accessibilityLabel === "일정 메뉴 더 보기",
      )[0]
      .props.onPress(),
  );
  await act(async () =>
    itinerary.tree.root
      .findAll(
        (n) =>
          n.type === "Text" &&
          n.children.includes("안 본 게시물 9개 보기"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(h.navigation.at(-1).params.postFilter, "pending");
  await act(async () => itinerary.tree.unmount());
  const list = await mountScreen(
    harness(h.navigation.at(-1).params, raw),
    "src/app/trip/[tripId]/(tabs)/candidates.tsx",
  );
  assert.equal(
    list.tree.root.findByType("FlatList").parent.props.data.length,
    9,
  );
  assert.equal(
    list.tree.root
      .findByType("FlatList")
      .parent.props.data.some((r) => r.id === post.id),
    false,
  );
  await act(async () =>
    list.tree.root
      .findAll((n) => n.type === "Text" && n.children.includes("전체 10"))[0]
      .parent.props.onPress(),
  );
  assert.equal(
    list.tree.root.findByType("FlatList").parent.props.data.length,
    10,
  );
  assert.ok(words(list.tree).includes("일정에 연결됨"));
  await act(async () => list.tree.unmount());
});
test("the 종류 is quiet text under the place name with a larger touch target", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris", date: "2026-11-12" }),
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const component = view.tree.root.findAll(
    (n) => typeof n.type === "function" && n.type.name === "ActivityButton",
  )[0];
  const touch = component.findAll((n) => n.type === "Pressable")[0];
  assert.ok(touch.props.style.minHeight + touch.props.hitSlop.top + touch.props.hitSlop.bottom >= 44);
  assert.equal(
    touch.findAll((n) => n.type === "View" && n.props.style?.backgroundColor).length,
    0,
  );
  const text = touch.findByType("Text");
  assert.equal(text.props.style.fontSize, 16);
  assert.equal([].concat(text.props.children).join("").includes("▾"), false);
  await act(async () => view.tree.unmount());
});

test("a folded stop shows the first line of its description with a small arrow, and nothing when it has none", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris", date: "2026-11-12" }),
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const entries = view.store.trips[0].days[0].items;
  const line = (name) =>
    view.tree.root.findAll(
      (n) => n.type === "Pressable" && n.props.accessibilityLabel?.startsWith(`${name} 설명 더보기: `),
    );
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", entries[0].id, {
      label: "Le Marais", description: "골목이 예뻐서 아침에 걷기 좋아요.", query: "Le Marais, Paris",
    }),
  );
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", entries[1].id, {
      label: "Ofr.", description: "", query: "Ofr., 20 Rue Dupetit-Thouars, Paris",
    }),
  );
  const first = line(entries[0].name);
  assert.equal(first.length, 1);
  assert.ok(first[0].props.accessibilityLabel.endsWith("아침에 걷기 좋아요."));
  assert.equal(first[0].findAllByType("Text")[0].props.numberOfLines, 1);
  assert.equal(line(entries[1].name).length, 0);
  await act(async () => first[0].props.onPress());
  assert.equal(line(entries[0].name).length, 0, "the preview gives way to the full text");
  assert.ok(words(view.tree).includes("골목이 예뻐서 아침에 걷기 좋아요."));
  await act(async () => view.tree.unmount());
});

test("a stop shows what to buy there, ticked in place, with a long list folded", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris", date: "2026-11-12" }),
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const before = view.store.trips[0].days[0].items;
  // Listed under the saved place's name, which the stop's own name differs from.
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", before[0].id, { label: "Pharmacie Test", description: "", query: "Pharmacie Test, Paris" }),
  );
  const order = view.store.trips[0].days[0].items.map((e) => `${e.id} ${e.time}`);
  const items = Array.from({ length: 9 }, (_, i) => ({ name: `크림 ${i + 1}`, note: i ? "" : "선물용 4개", place: "Pharmacie Test" }));
  await act(async () => view.inbox.addPlaceShopping(items, "paris"));
  const line = view.tree.root.findAll(
    (n) => n.type === "Pressable" && n.props.accessibilityLabel?.startsWith(`${before[0].name} 설명 더보기: `),
  )[0];
  assert.match(line.props.accessibilityLabel, /살 것 9/);
  await act(async () => line.props.onPress());
  assert.match(words(view.tree), /선물용 4개/);
  assert.match(words(view.tree), /크림 6/);
  assert.doesNotMatch(words(view.tree), /크림 7/);
  await act(async () => tapLabel(view, `${before[0].name} 살 것 모두 보기`));
  assert.match(words(view.tree), /크림 9/);
  await act(async () => tapLabel(view, "크림 2 구매완료"));
  assert.ok(view.inbox.state.shopping.find((s) => s.name === "크림 2").boughtAt);
  assert.match(words(view.tree), /살 것 8/);
  assert.deepEqual(view.store.trips[0].days[0].items.map((e) => `${e.id} ${e.time}`), order);
  await act(async () => view.tree.unmount());
});

test("a row's bookmark keeps the stop as 꼭 갈 곳, and its ··· menu opens the details", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris", date: "2026-11-12" }),
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  await act(async () =>
    view.store.bindLocation("paris", "2026-11-12", view.store.trips[0].days[0].items[0].id, {
      label: "Le Marais", description: "", query: "Le Marais, Paris",
    }),
  );
  const marks = () =>
    view.tree.root.findAll(
      (n) => n.type === "Pressable" && / 꼭 갈 곳(으로 표시| 해제)$/.test(n.props.accessibilityLabel || ""),
    );
  const name = marks()[0].props.accessibilityLabel.replace(/ 꼭 갈 곳.*$/, "");
  const entry = () => view.store.trips[0].days[0].items.find((e) => e.name === name);
  const was = !!entry().must;
  await act(async () => marks()[0].props.onPress());
  assert.equal(!!entry().must, !was);
  await act(async () => marks()[0].props.onPress());
  assert.equal(!!entry().must, was);
  await act(async () => tapLabel(view, `${name} 메뉴`));
  await act(async () => tapText(view, "자세히 펼치기"));
  assert.ok(view.tree.root.findAll((n) => n.props?.accessibilityLabel === `${name} 접기`).length);
  await act(async () => view.tree.unmount());
});

test("가까운 순 sorts what lies ahead in one tap, keeps meals and evening places, and can be undone", async () => {
  const lng = { A: 2.3, Lunch: 2.34, B: 2.38, C: 2.32, D: 2.36, "Wine Bar": 2.31 };
  const stop = (name, time, extra = {}) => ({
    id: "e-" + name, name, time, location: { label: name, query: `${name}, Paris`, description: "" }, ...extra,
  });
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-14", end: "2026-11-14", candidates: [], inspirations: [], importedPlaces: [],
    days: [{ date: "2026-11-14", mealsSet: true, items: [
      stop("A", "09:00", { visitedOn: "2026-11-14" }), stop("B", "10:00"), stop("Lunch", "12:30", { meal: "점심" }),
      stop("C", "14:00"), stop("D", "16:00"), stop("Wine Bar", "20:00"),
    ] }],
  };
  let offline = true;
  const h = harness({ tripId: "paris", date: "2026-11-14" }, JSON.stringify([trip]), {
    routeFetcher: async (_url, config) => {
      if (offline) throw Error("offline");
      const body = JSON.parse(config.body);
      return { ok: true, json: async () => body.kind === "locate"
        ? { located: Object.fromEntries(body.addresses.map((q) => [q, { lat: 48.85, lng: lng[q.replace(", Paris", "")] }])) }
        : { from: body.from, to: body.to, mode: body.mode, durationSeconds: 300, distanceMeters: 900, retrievedAt: "2026-11-14T00:00:00Z" } };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const items = () => view.store.trips[0].days[0].items;
  const names = () => [...items().map((e) => e.name)];
  const before = names();
  await act(async () => tapLabel(view, "가까운 순으로 정렬"));
  assert.ok(words(view.tree).includes("위치를 불러오지 못했어요"));
  assert.deepEqual(names(), before);
  offline = false;
  await act(async () => tapLabel(view, "가까운 순으로 정렬"));
  assert.deepEqual(names(), ["A", "C", "Lunch", "D", "B", "Wine Bar"]);
  assert.equal(items()[2].meal, "점심");
  assert.match(words(view.tree), /직선거리로 약 [\d.]+km 줄었어요/);
  // Again: nothing gets shorter, so nothing changes and no shorter distance is claimed.
  await act(async () => tapLabel(view, "가까운 순으로 정렬"));
  assert.ok(words(view.tree).includes("이미 가까운 순이에요."));
  assert.deepEqual(names(), ["A", "C", "Lunch", "D", "B", "Wine Bar"]);
  await act(async () => view.store.undoManualEdit("paris"));
  assert.deepEqual(names(), before);
  // Picking by hand starts with everything ticked: one tap clears it, so only a few need ticking.
  const ticked = () => view.tree.root.findAll((n) => n.type === "Icon" && n.props.name === "checkbox").length;
  await act(async () => tapLabel(view, "일정 메뉴 더 보기"));
  await act(async () => tapText(view, "장소를 골라 가까운 순으로 정렬"));
  assert.equal(ticked(), 5);
  await act(async () => tapText(view, "전체 해제"));
  assert.equal(ticked(), 0);
  assert.ok(words(view.tree).includes("2곳 이상 골라 주세요"));
  await act(async () => tapText(view, "전체 선택"));
  assert.equal(ticked(), 5);
  await act(async () => tapText(view, "전체 해제"));
  await act(async () => tapLabel(view, "B 방문 완료"));
  await act(async () => tapLabel(view, "C 방문 완료"));
  assert.equal(ticked(), 2);
  await act(async () => tapText(view, "고른 2곳 가까운 순으로"));
  assert.deepEqual(names(), ["A", "C", "Lunch", "B", "D", "Wine Bar"]);
  await act(async () => view.tree.unmount());
});

test("native planning flows from a manual saved place to review, then explicit application and the correct day", async () => {
  let sent;
  const h = harness({ tripId: "paris" }, null, {
    fetcher: async (url, options) => {
      sent = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({
          suggestions: [
            {
              type: "ADD",
              placeId: sent.places[0].id,
              date: sent.itinerary.find((d) => !d.existing.length).date,
              time: "10:00",
              reason: "입력 조건을 참고",
            },
          ],
        }),
      };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  const press = async (text) =>
    act(async () =>
      view.tree.root
        .findAll((n) => n.type === "Text" && n.children.includes(text))[0]
        .parent.props.onPress(),
    );
  await advancePlanner(view, 1);
  await press("장소 직접 추가");
  await act(async () => {
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "직접 추가할 장소 이름")
      .props.onChangeText("Test Gallery");
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "직접 추가할 장소 주소")
      .props.onChangeText("Test Gallery, Paris");
  });
  await press("확인한 주소로 장소 저장");
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await advancePlanner(view, 2);
  await press("AI로 일정 만들기");
  assert.ok(words(view.tree).includes("이렇게 여행해 볼까요?"));
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  assert.equal(sent.mode, "mobile_itinerary_draft");
  assert.equal(sent.places.length, 1);
  assert.equal(JSON.stringify(sent).includes("sourcePostIds"), false);
  const proposal = () =>
    view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" &&
        n.props.accessibilityRole === "checkbox" &&
        String(n.props.accessibilityLabel).endsWith("제안 선택"),
    )[0];
  assert.equal(proposal().props.accessibilityState.checked, true);
  await act(async () =>
    view.tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          String(n.props.accessibilityLabel).endsWith("제안 이유 자세히"),
      )[0]
      .props.onPress(),
  );
  assert.equal(proposal().props.accessibilityState.checked, true);
  await act(async () => tapText(view, "닫기"));
  await press("선택한 1곳과 고정 일정 적용");
  // The harness clock is 11-14 inside the trip: planning starts tomorrow.
  assert.equal(h.navigation.at(-1).params.date, "2026-11-15");
  assert.equal(h.navigation.at(-1).params.planApplied, "1");
  assert.equal(view.store.trips[0].days[0].items[0].must, true);
  assert.equal(
    view.store.trips[0].days[3].items.some((e) => e.name === "Test Gallery"),
    true,
  );
  await act(async () => view.tree.unmount());
});
test("native planning reports AI connection failure without touching any existing days", async () => {
  const h = harness({ tripId: "paris" }, null, {
    fetcher: async () => ({ ok: false }),
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => {
    const r = view.store.addManualPlace(
      "paris",
      "Test Museum",
      "Test Address Paris",
      "관광",
    );
  });
  const defaults = h
    .load("src/planner.ts")
    .defaultConditions(view.store.trips[0]);
  await act(async () => view.store.savePlanning("paris", defaults));
  // Reopen the form so it reads the persisted conditions, as a real navigation would.
  const raw = h.raw;
  await act(async () => view.tree.unmount());
  const next = harness({ tripId: "paris" }, raw, {
    fetcher: async () => ({ ok: false }),
  });
  const form = await mountScreen(next, "src/app/trip/[tripId]/plan.tsx");
  const before = JSON.stringify(form.store.trips[0].days);
  await advancePlanner(form, 2);
  await act(async () =>
    form.tree.root
      .findAll(
        (n) =>
          n.type === "Text" && n.children.includes("AI로 일정 만들기"),
      )[0]
      .parent.props.onPress(),
  );
  assert.ok(words(form.tree).includes("AI 서비스가 응답하지"));
  assert.equal(JSON.stringify(form.store.trips[0].days), before);
  await act(async () => form.tree.unmount());
});

test("in-app place search fills the selected address without creating a timed visit", async () => {
  const seed = harness({ tripId: "paris" });
  const v = await mount(seed);
  await act(async () =>
    v.store.importInstagram("paris", [
      {
        id: "search-post",
        name: "post",
        url: "https://instagram.com/p/SearchPlace1/",
        caption: "Test Museum",
        owner: "",
        username: "",
        collection: "Paris",
        category: "관광",
        candidates: [
          {
            id: "c",
            name: "Test Museum",
            kind: "caption",
            confidence: "medium",
          },
        ],
      },
    ]),
  );
  const post = v.store.trips[0].inspirations[0];
  await act(async () =>
    v.store.confirmInstagram("paris", [{ postId: post.id, candidateId: "c" }]),
  );
  const p = v.store.trips[0].importedPlaces[0];
  const before = JSON.stringify(v.store.trips[0].days);
  const h = harness({ tripId: "paris", placeId: p.id }, seed.raw, {
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        results: [
          {
            clientIndex: 0,
            match: {
              displayName: "Exact Museum",
              formattedAddress: "10 Exact Road, Paris",
              placeId: "google-test",
            },
          },
        ],
      }),
    }),
  });
  await act(async () => v.tree.unmount());
  const detail = await mountScreen(
    h,
    "src/app/trip/[tripId]/place/[placeId].tsx",
  );
  await act(async () =>
    detail.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("이름으로 주소 검색"),
      )[0]
      .parent.props.onPress(),
  );
  await act(async () =>
    detail.tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          n.props.accessibilityLabel ===
            "이 장소 선택 · 주소 가져오기: Exact Museum",
      )[0]
      .props.onPress(),
  );
  // Tapping a result only shows it; leaving now keeps the place unconfirmed.
  assert.equal(detail.store.trips[0].importedPlaces[0].matchStatus, "needs_confirmation");
  assert.ok(words(detail.tree).includes("이곳이 맞나요?"));
  await act(async () => tapText(detail, "이 주소로 확인"));
  assert.equal(
    detail.store.trips[0].importedPlaces[0].address,
    "10 Exact Road, Paris",
  );
  assert.equal(
    detail.store.trips[0].importedPlaces[0].matchStatus,
    "confirmed",
  );
  assert.equal(JSON.stringify(detail.store.trips[0].days), before);
  await act(async () => tapText(detail, "일정에 넣기"));
  assert.ok(words(detail.tree).includes("아직 미정 · AI가 배치"));
  assert.equal(
    detail.tree.root.findAll(
      (n) =>
        n.type === "Pressable" && n.props.accessibilityLabel === "오후",
    ).length,
    0,
  );
  await act(async () => detail.tree.unmount());
});

test("일정에 넣기 suggests a day still ahead, already picked; another day and order can be picked by hand", async () => {
  const button = (view) =>
    view.tree.root.findAll((n) => n.type === "Text" && /에 넣기$/.test(n.children.join("")) && n.children.join("") !== "일정에 넣기")[0];
  const open = async () => {
    const h = harness({ tripId: "paris", placeId: "ofr", date: "2026-11-12" });
    const view = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
    await act(async () => openMore(view));
    await act(async () => tapText(view, "일정에 넣기"));
    return { h, view };
  };
  // One tap adds the first suggestion, never on a day gone by (the clock is 2026-11-14).
  const one = await open();
  assert.ok(words(one.view.tree).includes("추천 자리"));
  const title = button(one.view).children.join("");
  await act(async () => tapText(one.view, title));
  const added = one.view.store.trips[0].days.find((d) => d.items.some((e) => e.placeId === "ofr"));
  assert.ok(added.date >= "2026-11-14", added.date);
  assert.equal(one.h.navigation.at(-1).params.date, added.date);
  await act(async () => one.view.tree.unmount());

  const { h, view } = await open();
  await act(async () => tapLabel(view, "날짜를 직접 고를게요"));
  assert.ok(!words(view.tree).includes("방문 시간"));
  assert.equal(view.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === "11월 12일 (목)").length, 0);
  await act(async () => tapLabel(view, "11월 15일 (일)"));
  await act(async () => tapLabel(view, "오전"));
  await act(async () => tapText(view, "이 날 일정에 추가"));
  const day = view.store.trips[0].days.find((d) => d.date === "2026-11-15");
  const { shownWhen } = h.load("src/moveDay.ts");
  assert.equal(shownWhen(view.store.trips[0], day.date, day.items.find((e) => e.placeId === "ofr")), "오전");
  assert.equal(h.navigation.at(-1).params.date, day.date);
  await act(async () => view.tree.unmount());
});

test("trip cover selection previews, saves persistently and can restore the default without altering itinerary", async () => {
  const h = harness({ tripId: "paris" }, null, {
    photoResult: {
      canceled: false,
      assets: [{ uri: "file:///cache/chosen.jpg", fileSize: 3000 }],
    },
  });
  const form = await mountScreen(h, "src/app/trip/[tripId]/edit.tsx");
  const before = JSON.stringify(form.store.trips[0].days);
  await advancePlanner(form, 2);
  const click = async (view, label) =>
    act(async () =>
      view.tree.root
        .findAll((n) => n.type === "Text" && n.children.includes(label))[0]
        .parent.props.onPress(),
    );
  await click(form, "사진 보관함에서 선택");
  assert.equal(form.store.trips[0].coverUri, undefined);
  await click(form, "변경사항 저장");
  assert.match(
    form.store.trips[0].coverUri,
    /^file:\/\/\/test-documents\/trip-covers\//,
  );
  const saved = form.store.trips[0].coverUri;
  assert.equal(h.load("src/images.ts").imageSource(saved).uri, saved);
  assert.equal(JSON.stringify(form.store.trips[0].days), before);
  const raw = h.raw;
  await act(async () => form.tree.unmount());
  const restarted = await mountScreen(
    harness({ tripId: "paris" }, raw),
    "src/app/trip/[tripId]/edit.tsx",
  );
  assert.equal(restarted.store.trips[0].coverUri, saved);
  await click(restarted, "기본 사진으로 되돌리기");
  await click(restarted, "변경사항 저장");
  assert.equal(restarted.store.trips[0].coverUri, "");
  assert.equal(JSON.stringify(restarted.store.trips[0].days), before);
  await act(async () => restarted.tree.unmount());
});

test("cancelling photo picker keeps the existing cover", async () => {
  const h = harness({ tripId: "paris" }, null, {
    photoResult: { canceled: true },
  });
  const form = await mountScreen(h, "src/app/trip/[tripId]/edit.tsx");
  await act(async () =>
    form.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("사진 보관함에서 선택"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(form.store.trips[0].coverUri, undefined);
  assert.equal(
    form.tree.root.findAll(
      (n) => n.type === "Text" && n.children.includes("변경사항 저장"),
    )[0].parent.props.disabled,
    true,
  );
  await act(async () => form.tree.unmount());
});

test("photo copy failure leaves saved cover unchanged and displays an error", async () => {
  const h = harness({ tripId: "paris" }, null, {
    photoResult: {
      canceled: false,
      assets: [{ uri: "file:///cache/photo.jpg" }],
    },
    photoCopyError: true,
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/edit.tsx");
  await act(async () =>
    view.tree.root
      .findAll(
        (n) => n.type === "Text" && n.children.includes("사진 보관함에서 선택"),
      )[0]
      .parent.props.onPress(),
  );
  assert.equal(view.store.trips[0].coverUri, undefined);
  assert.ok(words(view.tree).includes("사진을 가져오지 못했어요."));
  await act(async () => view.tree.unmount());
});

test("transport controls independently toggle and keep at least one mode", async () => {
  const view = await mountScreen(
    harness({ tripId: "paris" }),
    "src/app/trip/[tripId]/plan.tsx",
  );
  await advancePlanner(view, 2);
  // Transport opens from its 이동 row, under 세부 조건.
  await act(async () => tapText(view, "세부 조건"));
  await act(async () => tapText(view, "이동"));
  const control = (mode) =>
    view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" && n.props.accessibilityLabel === `${mode} 이용`,
    )[0];
  assert.equal(control("도보").props.accessibilityState.checked, true);
  assert.equal(control("대중교통").props.accessibilityState.checked, true);
  await act(async () => control("차").props.onPress());
  await act(async () => control("도보").props.onPress());
  await act(async () => control("대중교통").props.onPress());
  assert.equal(control("차").props.accessibilityState.checked, true);
  await act(async () => control("차").props.onPress());
  assert.equal(control("차").props.accessibilityState.checked, true);
  assert.ok(words(view.tree).includes("하나 이상"));
  await act(async () => view.tree.unmount());
});

test("legacy planning with unselected saved places exposes counts and explicit select-all recovery", async () => {
  const h = harness({ tripId: "paris" });
  const seed = await mount(h);
  await act(async () =>
    seed.store.addManualPlace("paris", "Saved Museum", "Street, Paris", "관광"),
  );
  const planner = h.load("src/planner.ts");
  const c = planner.defaultConditions(seed.store.trips[0]);
  c.selectedIds = [];
  delete c.knownPlaceIds;
  await act(async () => seed.store.savePlanning("paris", c));
  const raw = h.raw;
  await act(async () => seed.tree.unmount());
  const view = await mountScreen(
    harness({ tripId: "paris" }, raw),
    "src/app/trip/[tripId]/plan.tsx",
  );
  const proposalButton = () =>
    view.tree.root.findAll(
      (n) =>
        n.type === "Text" && n.children.includes("AI로 일정 만들기"),
    )[0].parent;
  await advancePlanner(view, 1);
  assert.ok(words(view.tree).includes("0곳 선택"));
  await act(async () => tapText(view, "모두 선택"));
  await advancePlanner(view, 2);
  assert.equal(proposalButton().props.disabled, false);
  await act(async () => view.tree.unmount());
});

test("modern travel home routes its next action by state without changing trip data", async () => {
  const source = harness({ tripId: "paris" }).load("src/data.ts").trips;
  for (const kind of ["discover", "plan", "record"]) {
    const data = JSON.parse(JSON.stringify(source));
    const t = data[0];
    t.days = [];
    t.start = "";
    t.end = "";
    t.candidates = [];
    if (kind === "plan") t.candidates = ["ofr"];
    if (kind === "record") {
      t.start = "2020-01-01";
      t.end = "2020-01-02";
      t.days = [
        { date: t.start, items: [] },
        { date: t.end, items: [] },
      ];
    }
    const raw = JSON.stringify(data);
    const h = harness({ tripId: "paris" }, raw);
    const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/index.tsx");
    await act(async () =>
      tapText(
        view,
        kind === "discover"
          ? "가고 싶은 장소 모으기"
          : kind === "plan"
            ? "모은 장소 1곳으로 일정 만들기"
            : "여행을 기록으로 남기기",
      ),
    );
    assert.equal(
      h.navigation.at(-1).pathname,
      kind === "discover"
        ? "/trip/[tripId]/instagram"
        : kind === "plan"
          ? "/trip/[tripId]/plan"
          : "/trip/[tripId]/journal",
    );
    assert.equal(JSON.stringify(view.store.trips), raw);
    await act(async () => view.tree.unmount());
  }
});

test("post list opened from itinerary returns to its date while direct tab access retains chapter navigation", async () => {
  for (const fromItinerary of [true, false]) {
    const h = harness(
      {
        tripId: "paris",
        date: "2026-11-13",
        returnTo: fromItinerary ? "itinerary" : "",
      },
      null,
      { pathname: "/trip/paris/candidates" },
    );
    const view = await mountScreen(
      h,
      "src/app/trip/[tripId]/(tabs)/_layout.tsx",
    );
    const header = view.tree.root
      .findByType("Tabs")
      .props.screenOptions.headerLeft();
    assert.equal(
      header.props.accessibilityLabel,
      fromItinerary ? "일정으로 돌아가기" : "여행 홈으로",
    );
    await act(async () => header.props.onPress());
    if (fromItinerary) {
      assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]/itinerary");
      assert.equal(h.navigation.at(-1).params.date, "2026-11-13");
    } else assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]");
    await act(async () => view.tree.unmount());
  }
});

test("AI omissions are filled by the explicit constraint scheduling pass without applying anything", async () => {
  const source = JSON.parse(
    JSON.stringify(harness({}).load("src/data.ts").trips),
  );
  const t = source[0];
  t.start = "2027-02-01";
  t.end = "2027-02-02";
  t.days = [
    { date: t.start, items: [] },
    { date: t.end, items: [] },
  ];
  t.candidates = ["confirmed-shop"];
  t.importedPlaces = [
    {
      id: "confirmed-shop",
      name: "Shop",
      query: "Test Road",
      category: "쇼핑",
      area: "Tokyo",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    },
  ];
  let calls = 0;
  const requests = [];
  const h = harness({ tripId: "paris" }, JSON.stringify(source), {
    fetcher: async (url, o) => {
      if (url.endsWith("/hours")) throw Error("offline"); // the plan goes on without opening hours
      const r = JSON.parse(o.body);
      requests.push(r);
      calls++;
      return {
        ok: true,
        json: async () => ({
          suggestions:
            calls <= 2
              ? []
              : [
                  {
                    type: "ADD",
                    placeId: r.places[0].id,
                    date: "2027-02-01",
                    time: "09:00",
                  },
                ],
        }),
      };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  await advancePlanner(view, 2);
  await act(async () => tapText(view, "AI로 일정 만들기"));
  assert.equal(calls, 2);
  assert.ok(words(view.tree).includes("이렇게 여행해 볼까요?"));
  assert.equal(view.store.trips[0].planDraft.rows.length, 1);
  assert.equal(words(view.tree).includes("선택한 0곳과 고정 일정 적용"), false);
  assert.ok(
    view.store.trips[0].planDraft.issues.some((v) =>
      v.includes("AI 응답에서 미배치된"),
    ),
  );
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await act(async () => view.tree.unmount());
});

test("journal photo and short memo survive restart, edit and delete while itinerary stays unchanged", async () => {
  const h = harness({ tripId: "paris" }, null, {
    photoResult: {
      canceled: false,
      assets: [{ uri: "file:///cache/memory.jpg", fileSize: 1000 }],
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/journal.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  await act(async () => tapText(view, "＋ 방문 기록 남기기"));
  const choice = view.tree.root.findAll(
    (n) => n.type === "Pressable" && n.props.accessibilityRole === "radio",
  )[0];
  await act(async () => choice.props.onPress());
  await act(async () =>
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "기록 메모")
      .props.onChangeText("작은 서점의 기억"),
  );
  await act(async () => tapText(view, "사진 선택"));
  await act(async () => tapText(view, "기록 저장"));
  const record = view.store.trips[0].journal[0];
  assert.match(record.photoUri, /journal-photos/);
  assert.equal(record.note, "작은 서점의 기억");
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  const raw = h.raw;
  await act(async () => view.tree.unmount());
  const restarted = await mountScreen(
    harness({ tripId: "paris" }, raw),
    "src/app/trip/[tripId]/(tabs)/journal.tsx",
  );
  assert.ok(words(restarted.tree).includes("작은 서점의 기억"));
  await act(async () =>
    restarted.tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          n.props.accessibilityLabel === `${record.placeName} 기록 수정`,
      )[0]
      .props.onPress(),
  );
  await act(async () =>
    restarted.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "기록 메모")
      .props.onChangeText("다시 가고 싶은 곳"),
  );
  await act(async () => tapText(restarted, "기록 저장"));
  assert.equal(restarted.store.trips[0].journal[0].id, record.id);
  await act(async () =>
    restarted.tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          n.props.accessibilityLabel === `${record.placeName} 기록 수정`,
      )[0]
      .props.onPress(),
  );
  await act(async () => tapText(restarted, "이 기록 삭제"));
  await act(async () => tapText(restarted, "삭제 취소"));
  assert.equal(restarted.store.trips[0].journal.length, 1);
  await act(async () => tapText(restarted, "이 기록 삭제"));
  await act(async () => tapText(restarted, "기록 삭제 확인"));
  assert.equal(restarted.store.trips[0].journal.length, 0);
  assert.equal(JSON.stringify(restarted.store.trips[0].days), before);
  await act(async () => restarted.tree.unmount());
});

test("diary opens a photo full screen, edits from there, and adds another photo to the same place", async () => {
  const seed = JSON.parse(JSON.stringify(harness({}).load("src/data.ts").trips));
  const day = seed[0].days.find((d) => d.items.some((e) => e.id === "original-3"));
  const at = { entryId: "original-3", date: day.date, placeName: "서점", createdAt: "2026-11-13T00:00:00Z" };
  seed[0].journal = [{ ...at, id: "a", note: "첫 기억", photoUri: "file:///old/journal-photos/a.jpg" }];
  const h = harness({ tripId: "paris" }, JSON.stringify(seed), {
    photoResult: { canceled: false, assets: [{ uri: "file:///cache/b.jpg", fileSize: 1000 }] },
  });
  const v = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/journal.tsx");
  const photo = () => v.tree.root.findAll((n) => n.type === "Image" && n.props.accessibilityLabel === "서점 기록 사진")[0];
  // A stale path is retried in the current folder, then says the file is missing; the record stays.
  await act(async () => photo().props.onError());
  assert.equal(photo().props.source.uri, "file:///test-documents/journal-photos/a.jpg");
  await act(async () => photo().props.onError());
  assert.equal(photo(), undefined);
  assert.equal(v.store.trips[0].journal[0].photoUri, "file:///old/journal-photos/a.jpg");
  await act(async () => tapLabel(v, "서점 사진 크게 보기"));
  assert.ok(words(v.tree).includes("사진 닫기"));
  await act(async () => tapLabel(v, "이 사진의 기록 수정"));
  assert.ok(!words(v.tree).includes("사진 닫기"));
  await act(async () => new Promise((r) => setTimeout(r, 500)));
  assert.ok(words(v.tree).includes("기록 수정"));
  await act(async () => tapText(v, "이 장소에 사진 더 남기기"));
  await act(async () => tapText(v, "사진 선택"));
  await act(async () => tapText(v, "기록 저장"));
  const journal = v.store.trips[0].journal;
  assert.equal(journal.length, 2);
  assert.equal(JSON.stringify(journal[0]), JSON.stringify(seed[0].journal[0]));
  assert.equal(journal[1].entryId, "original-3");
  assert.equal(journal[1].date, day.date);
  assert.ok(words(v.tree).includes("서점 사진 2 크게 보기"));
  await act(async () => v.tree.unmount());
});

test("a non-Paris day offers saved places and manual add rather than an empty Paris example", async () => {
  const source = JSON.parse(
    JSON.stringify(harness({}).load("src/data.ts").trips),
  );
  source[0].city = "Tokyo";
  const h = harness(
    { tripId: "paris", date: source[0].start },
    JSON.stringify(source),
  );
  const view = await mountScreen(h, "src/app/trip/[tripId]/recommend.tsx");
  assert.equal(words(view.tree).includes("Paris 예시"), false);
  await act(async () => tapText(view, "장소 직접 추가하기"));
  const field = (label) =>
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === label);
  await act(async () =>
    field("장소 검색어").props.onChangeText("Test Tokyo Shop"),
  );
  await act(async () =>
    field("추가할 장소 주소").props.onChangeText("Confirmed Street, Tokyo"),
  );
  const before = JSON.stringify(view.store.trips[0].days);
  await act(async () => tapText(view, "이 주소로 저장하고 계속"));
  assert.equal(h.navigation.at(-1).params.addToDay, "1");
  assert.equal(h.navigation.at(-1).params.date, source[0].start);
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await act(async () => view.tree.unmount());
});

test("adding an unverified saved place to a day confirms its address before opening the time sheet", async () => {
  const source = JSON.parse(
    JSON.stringify(harness({}).load("src/data.ts").trips),
  );
  source[0].candidates = ["unverified"];
  source[0].importedPlaces = [
    {
      id: "unverified",
      name: "Test Shop",
      query: "Test Shop Tokyo",
      area: "Tokyo",
      category: "쇼핑",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "needs_confirmation",
    },
  ];
  const h = harness(
    {
      tripId: "paris",
      placeId: "unverified",
      date: source[0].start,
      addToDay: "1",
    },
    JSON.stringify(source),
  );
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/place/[placeId].tsx",
  );
  assert.equal(
    view.tree.root
      .findAllByType("Pressable")
      .some((n) => n.props.accessibilityLabel === "날짜를 직접 고를게요"),
    false,
  );
  await act(async () => tapText(view, "검색에 없으면 주소 직접 입력"));
  await act(async () =>
    view.tree.root
      .findAllByType("TextInput")
      .find((n) => n.props.accessibilityLabel === "확인할 지도 검색어")
      .props.onChangeText("Confirmed Road, Tokyo"),
  );
  await act(async () => tapText(view, "이 주소로 확인"));
  assert.equal(
    view.tree.root
      .findAllByType("Pressable")
      .some((n) => n.props.accessibilityLabel === "날짜를 직접 고를게요"),
    true,
  );
  assert.equal(
    view.store.trips[0].days[0].items.some((e) => e.placeId === "unverified"),
    false,
  );
  await act(async () => view.tree.unmount());
});

test("Tokyo can propose a geographic insertion with unknown transit, but requires explicit provisional acceptance", async () => {
  const seed = harness({}),
    source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips)),
    t = source[0];
  t.city = "Tokyo";
  t.country = "Japan";
  t.start = t.end = "2027-02-01";
  t.days = [
    {
      date: t.start,
      items: [
        {
          id: "protected-tsuchiya",
          name: "츠치야",
          time: "18:00",
          durationMinutes: 60,
          must: true,
          location: {
            label: "츠치야",
            query: "Existing Tokyo Address",
            description: "",
          },
        },
      ],
    },
  ];
  t.candidates = ["ozeki"];
  t.importedPlaces = [
    {
      id: "ozeki",
      name: "OZEKI TOKYO GALLERY",
      query: "Confirmed Gallery Address",
      address: "Confirmed Gallery Address",
      category: "관광",
      area: "Tokyo",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    },
  ];
  delete t.planning;
  delete t.planDraft;
  const h = harness({ tripId: t.id }, JSON.stringify(source), {
    routeFetcher: async (_, o) => {
      const b = JSON.parse(o.body);
      return {
        ok: true,
        json: async () => ({
          provider: "Google Maps",
          retrievedAt: "2026-11-15T12:00:00Z",
          routes: b.addresses.flatMap((from) =>
            b.addresses
              .filter((to) => to !== from)
              .map((to) => ({
                from,
                to,
                mode: "walking",
                durationSeconds: 193 * 60,
                distanceMeters: 14000,
                retrievedAt: "2026-11-15T12:00:00Z",
              })),
          ),
        }),
      };
    },
    fetcher: async (_, o) => ({
      ok: true,
      json: async () => ({
        suggestions: [
          {
            type: "ADD",
            placeId: JSON.parse(o.body).places[0].id,
            date: t.start,
            time: "16:00",
          },
        ],
      }),
    }),
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx"),
    before = JSON.stringify(view.store.trips[0].days);
  await advancePlanner(view, 2);
  await act(async () => tapText(view, "AI로 일정 만들기"));
  const visible = words(view.tree);
  assert.ok(
    visible.includes("Google API는 일본 대중교통 시간을 제공하지 않아요"),
  );
  assert.ok(visible.includes("이동 시간 확인이 필요한 배치안"));
  assert.ok(visible.includes("실제 소요시간이 아니에요"));
  assert.equal(visible.includes("193분"), false);
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  assert.equal(view.store.trips[0].planDraft.rows.length, 1);
  const selected = view.store.trips[0].planDraft.rows.map((r) => r.id);
  assert.equal(view.store.applyDraft(t.id, selected).ok, false);
  const action = view.tree.root.findAll(
    (n) =>
      n.type === "Text" && n.children.includes("선택한 1곳 임시 일정으로 추가"),
  )[0].parent;
  assert.equal(action.props.disabled, true);
  await act(async () =>
    view.tree.root
      .findAll(
        (n) =>
          n.type === "Pressable" &&
          n.props.accessibilityLabel ===
            "대중교통 시간 미확인 구간을 확인하고 임시 일정으로 추가",
      )[0]
      .props.onPress(),
  );
  await act(async () => tapText(view, "선택한 1곳 임시 일정으로 추가"));
  const stored = view.store.trips[0].days[0].items;
  assert.equal(stored.find((e) => e.id === "protected-tsuchiya").time, "18:00");
  assert.equal(
    stored.find((e) => e.placeId === "ozeki").needsTransitCheck,
    true,
  );
  await act(async () => view.tree.unmount());
});

test("AI planning is one screen: setting rows show their values, places open in place and Instagram returns to planning", async () => {
  const h = harness({ tripId: "paris" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  assert.ok(words(view.tree).includes("AI로 일정 짜기"));
  // What changes from plan to plan is out in the open, 추가 요청 as a box to write in at once.
  for (const label of ["기간", "장소", "여행 속도", "추가 요청", "세부 조건"])
    assert.ok(words(view.tree).includes(`"${label}"`), label);
  assert.ok(view.tree.root.findAll((n) => n.props.accessibilityLabel === "AI에게 전할 여행 요청").length);
  // The rest waits folded, with its main values on the row.
  const folded = ["하루 시간", "식사·휴식", "이동", "장소 사이 여유", "숙소", "항공편", "예약"];
  for (const label of folded) assert.equal(words(view.tree).includes(`"${label}"`), false, label);
  assert.match(words(view.tree), /\d\d:\d\d–\d\d:\d\d/);
  await act(async () => tapText(view, "세부 조건"));
  for (const label of folded) assert.ok(words(view.tree).includes(`"${label}"`), label);
  // The button is not part of the scrolling page.
  assert.equal(view.tree.root.findAllByType("ScrollView").some((x) => x.findAll((n) => n.type === "Text" && n.children.includes("AI로 일정 만들기")).length), false);
  // No hidden steps, no 자세히, one button.
  assert.equal(words(view.tree).includes("자세히"), false);
  assert.equal(words(view.tree).includes("이전 단계"), false);
  assert.equal(words(view.tree).includes("조건만 저장"), false);
  assert.ok(words(view.tree).includes("AI로 일정 만들기"));
  assert.equal(h.headerOptions.headerLeft, undefined);
  // A row opens just its setting.
  assert.equal(words(view.tree).includes("하루 시작"), false);
  await act(async () => tapText(view, "하루 시간"));
  assert.ok(words(view.tree).includes("하루 시작"));
  await act(async () => tapText(view, "장소"));
  assert.equal(words(view.tree).includes("하루 시작"), false);
  await act(async () => tapText(view, "Instagram JSON에서 장소 가져오기"));
  assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]/instagram");
  assert.equal(h.navigation.at(-1).params.returnTo, "plan");
  await act(async () => tapText(view, "예약"));
  assert.equal(h.navigation.at(-1).params.focus, "fixed");
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await act(async () => view.tree.unmount());
});
test("candidate navigation launched from the wizard returns to AI planning instead of chapters", async () => {
  const h = harness({ tripId: "paris", returnTo: "plan" }, null, {
    pathname: "/trip/paris/candidates",
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/_layout.tsx");
  const back = view.tree.root
    .findByType("Tabs")
    .props.screenOptions.headerLeft();
  assert.equal(back.props.accessibilityLabel, "AI 계획으로 돌아가기");
  await act(async () => back.props.onPress());
  assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]/plan");
  await act(async () => view.tree.unmount());
});

test("hotel search in the stay sheet keeps the typed name and displays permission failures", async () => {
  const h = harness({ tripId: "paris", focus: "stays" }, null, {
    fetcher: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Permission denied" }),
    }),
    routeFetcher: async () => ({
      ok: false,
      json: async () => ({ message: "Places API (New) 권한을 확인해 주세요." }),
    }),
  });
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(v, "숙소 찾기"));
  const field = (label) =>
    v.tree.root.findAll(
      (n) => n.type === "TextInput" && n.props.accessibilityLabel === label,
    )[0];
  await act(async () =>
    field("장소 검색어").props.onChangeText("Daiichi Hotel Tokyo"),
  );
  await act(async () => tapText(v, "이름으로 주소 검색"));
  assert.ok(words(v.tree).includes("Places API (New)"));
  assert.equal(field("장소 검색어").props.value, "Daiichi Hotel Tokyo");
  await act(async () => v.tree.unmount());
});

test("airport autocomplete accepts Korean, English and codes; unfinished flights save and do not block the next step", async () => {
  const h = harness({ tripId: "paris", focus: "flights" });
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(v, "＋ 가는 항공편 추가"));
  const field = (label) =>
    v.tree.root.findAll(
      (n) => n.type === "TextInput" && n.props.accessibilityLabel === label,
    )[0];
  await act(async () => field("항공편 1 출발 공항").props.onChangeText("인천"));
  let airport = v.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "항공편 1 출발 공항: 인천국제공항 ICN",
  )[0];
  assert.ok(airport);
  await act(async () => airport.props.onPress());
  await act(async () => field("항공편 1 도착 공항").props.onChangeText("CDG"));
  airport = v.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel ===
        "항공편 1 도착 공항: 파리 샤를드골 공항 CDG",
  )[0];
  assert.ok(airport);
  await act(async () => airport.props.onPress());
  await act(async () => tapText(v, "이 항공편 저장"));
  await act(async () => tapText(v, "＋ 돌아오는 항공편 추가"));
  await act(async () => tapText(v, "저장"));
  const flights = v.store.trips[0].planning.flights;
  assert.equal(flights.length, 2);
  assert.equal(flights[0].pending, false);
  assert.ok(flights[0].query.includes("CDG"));
  assert.equal(flights[1].pending, true);
  const raw = h.raw;
  await act(async () => v.tree.unmount());
  const resumed = await mountScreen(
    harness({ tripId: "paris" }, raw),
    "src/app/trip/[tripId]/plan.tsx",
  );
  assert.equal(resumed.store.trips[0].planning.flights[1].pending, true);
  await act(async () => resumed.tree.unmount());
});

test("visit check persists, can undo, protects completed manual edits and day review returns to itinerary editing", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-13" });
  const view = await mountScreen(
    h,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  const checkbox = () =>
    view.tree.root.findAll(
      (n) =>
        n.type === "Pressable" &&
        n.props.accessibilityLabel === "Musée Carnavalet 방문 완료",
    )[0];
  assert.equal(checkbox().props.accessibilityState.checked, false);
  const original = JSON.parse(JSON.stringify(view.store.trips[0].days));
  await act(async () => checkbox().props.onPress());
  assert.equal(checkbox().props.accessibilityState.checked, true);
  assert.equal(view.store.trips[0].days[1].items[0].visitedOn, "2026-11-13");
  assert.equal(
    h
      .load("src/manualEditing.ts")
      .lockReason(
        view.store.trips[0],
        "2026-11-13",
        view.store.trips[0].days[1].items[0],
      ),
    "다녀온 장소 보호",
  );
  const raw = h.raw;
  await act(async () => view.tree.unmount());
  const h2 = harness({ tripId: "paris", date: "2026-11-13" }, raw);
  const resumed = await mountScreen(
    h2,
    "src/app/trip/[tripId]/(tabs)/itinerary.tsx",
  );
  let check = resumed.tree.root.findAll(
    (n) =>
      n.type === "Pressable" &&
      n.props.accessibilityLabel === "Musée Carnavalet 방문 완료",
  )[0];
  assert.equal(check.props.accessibilityState.checked, true);
  await act(async () => check.props.onPress());
  assert.equal(
    JSON.stringify(resumed.store.trips[0].days),
    JSON.stringify(original),
  );
  // Day review moved into the header menu: other-day moves open the editor.
  await act(async () =>
    resumed.tree.root
      .findAll(
        (n) => n.type === "Pressable" && n.props.accessibilityLabel === "일정 메뉴 더 보기",
      )[0]
      .props.onPress(),
  );
  await act(async () => tapText(resumed, "장소 날짜 변경"));
  await act(async () => new Promise((r) => setTimeout(r, 450)));
  await act(async () => tapText(resumed, "여러 곳 한꺼번에 고치기"));
  assert.equal(h2.navigation.at(-1).pathname, "/trip/[tripId]/edit-itinerary");
  assert.equal(h2.navigation.at(-1).params.date, "2026-11-13");
  await act(async () => resumed.tree.unmount());
});

test("visit checks allow future dates, remain reversible and also tick off nonvisit anchors", async () => {
  const h = harness({ tripId: "paris" }),
    v = await mount(h);
  const original = JSON.stringify(v.store.trips);
  const visit = h.load("src/visits.ts");
  assert.equal(
    visit.setVisit(
      v.store.trips,
      "paris",
      "2026-11-13",
      "original-3",
      true,
      "2026-11-12",
    ).ok,
    true,
  );
  assert.equal(
    visit.setVisit(
      v.store.trips,
      "paris",
      "2026-11-12",
      "original-2",
      true,
      "2026-11-18",
    ).ok,
    true,
  );
  assert.equal(JSON.stringify(v.store.trips), original);
  await act(async () => v.tree.unmount());
});

test("move proposal application persists original identity and history, refuses stale reuse and undo restores both atomically", async () => {
  const seed = harness({ tripId: "paris" });
  const base = seed.load("src/data.ts").trips[0];
  const t = {
    ...base,
    start: "2027-01-01",
    end: "2027-01-02",
    days: [
      {
        date: "2027-01-01",
        items: [
          {
            id: "move-original",
            name: "Musée Carnavalet",
            time: "10:00",
            placeId: "carnavalet",
            customTag: "전시",
          },
        ],
      },
      { date: "2027-01-02", items: [] },
    ],
  };
  const h = harness({ tripId: "paris" }, JSON.stringify([t])),
    v = await mount(h);
  const { prepareReplan } = h.load("src/replanning.ts");
  const work = prepareReplan(v.store.trips[0], t.start, ["move-original"]);
  const draft = h.load("src/aiPlanner.ts").decodePlan(work.trip, {
    suggestions: [
      {
        type: "ADD",
        placeId: "replan-move-original",
        date: t.end,
        time: "11:00",
        reason: "거리와 남은 일정 고려",
      },
    ],
  });
  assert.equal(draft.rows.length, 1);
  const proposal = { ...work, draft };
  await act(async () =>
    assert.equal(
      v.store.applyReplan("paris", proposal, [draft.rows[0].id]).ok,
      true,
    ),
  );
  assert.equal(v.store.trips[0].days[1].items[0].id, "move-original");
  assert.equal(v.store.trips[0].days[1].items[0].customTag, "전시");
  assert.equal(v.store.trips[0].replanHistory.length, 1);
  await act(async () =>
    assert.equal(
      v.store.applyReplan("paris", proposal, [draft.rows[0].id]).ok,
      false,
    ),
  );
  const raw = h.raw;
  const restored = await mount(harness({ tripId: "paris" }, raw));
  assert.equal(
    restored.store.trips[0].replanHistory[0].changes[0].entryId,
    "move-original",
  );
  assert.equal(restored.store.trips[0].days[1].items.length, 1);
  await act(async () => restored.tree.unmount());
  await act(async () => assert.equal(v.store.undoManualEdit("paris").ok, true));
  assert.equal(v.store.trips[0].days[0].items[0].id, "move-original");
  assert.equal(v.store.trips[0].replanHistory, undefined);
  await act(async () => v.tree.unmount());
});

test("route time loads automatically on mode change, uses cache and offers Maps for unsupported transit", async () => {
  const calls = [];
  const h = harness({}, null, {
    routeFetcher: async (_url, config) => {
      const b = JSON.parse(config.body);
      calls.push(b.mode);
      return {
        ok: true,
        json: async () => ({
          mode: b.mode,
          durationSeconds: b.mode === "walking" ? 6360 : 1200,
          distanceMeters: 8000,
          retrievedAt: new Date().toISOString(),
        }),
      };
    },
  });
  const { RouteTime } = h.load("src/routeTimeUI.tsx");
  let tree;
  await act(async () => {
    tree = create(
      React.createElement(RouteTime, { from: "A", to: "B", mode: "walking" }),
    );
  });
  assert.deepEqual(calls, ["walking"]);
  assert.ok(words(tree).includes("1시간 46분"));
  await act(async () =>
    tree.update(
      React.createElement(RouteTime, { from: "A", to: "B", mode: "driving" }),
    ),
  );
  assert.deepEqual(calls, ["walking", "driving"]);
  assert.ok(words(tree).includes("20분"));
  await act(async () =>
    tree.update(
      React.createElement(RouteTime, { from: "A", to: "B", mode: "walking" }),
    ),
  );
  assert.equal(calls.length, 2);
  await act(async () =>
    tree.update(
      React.createElement(RouteTime, {
        from: "A",
        to: "B",
        mode: "transit",
        unavailableTransit: true,
      }),
    ),
  );
  assert.equal(calls.length, 2);
  assert.ok(words(tree).includes("Google Maps에서 전철·버스 확인"));
  await act(async () => tree.unmount());
});

test("visited-place diary link opens a preselected photo/memo entry and saves without moving the itinerary", async () => {
  const h = harness({
    tripId: "paris",
    entryId: "original-3",
    date: "2026-11-13",
    writeRecord: "new-record",
  });
  const v = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/journal.tsx");
  const before = JSON.stringify(v.store.trips[0].days);
  const memo = v.tree.root.findAll(
    (n) => n.type === "TextInput" && n.props.accessibilityLabel === "기록 메모",
  )[0];
  assert.ok(memo);
  assert.ok(words(v.tree).includes("다른 장소 선택"));
  await act(async () => memo.props.onChangeText("직접 보니 더 좋았던 곳"));
  await act(async () => tapText(v, "기록 저장"));
  assert.equal(v.store.trips[0].journal[0].entryId, "original-3");
  assert.equal(v.store.trips[0].journal[0].note, "직접 보니 더 좋았던 곳");
  assert.equal(JSON.stringify(v.store.trips[0].days), before);
  await act(async () => v.tree.unmount());
});

test("automatic route lookup recovers from a briefly busy previous request without another user tap", async () => {
  let calls = 0;
  const h = harness({}, null, {
    routeFetcher: async (_url, config) => {
      const b = JSON.parse(config.body);
      calls++;
      return calls === 1
        ? {
            ok: false,
            status: 429,
            json: async () => ({ message: "다른 지도 조회가 진행 중이에요." }),
          }
        : {
            ok: true,
            json: async () => ({
              mode: b.mode,
              durationSeconds: 600,
              distanceMeters: 700,
              retrievedAt: new Date().toISOString(),
            }),
          };
    },
  });
  const { RouteTime } = h.load("src/routeTimeUI.tsx");
  let tree;
  await act(async () => {
    tree = create(
      React.createElement(RouteTime, { from: "C", to: "D", mode: "walking" }),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 650));
  });
  assert.equal(calls, 2);
  assert.ok(words(tree).includes("10분"));
  await act(async () => tree.unmount());
});

test("arrival-day hotel preference and confirmed luggage storage save from the stay sheet", async () => {
  const h = harness({ tripId: "paris", focus: "stays" }),
    v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(v, "숙소 찾기"));
  const field = (label) =>
    v.tree.root.findAll(
      (n) => n.type === "TextInput" && n.props.accessibilityLabel === label,
    )[0];
  await act(async () => field("장소 검색어").props.onChangeText("Test Hotel"));
  await act(async () => field("숙소 주소").props.onChangeText("Test Hotel Paris"));
  const check = (label) =>
    v.tree.root
      .findAll((n) => n.type === "Text" && n.children.includes(label))[0]
      .parent;
  const press = (label) => {
    let n = check(label);
    while (n && typeof n.props.onPress !== "function") n = n.parent;
    return n.props.onPress();
  };
  await act(async () => press("체크인 전 짐 보관이 된다고 확인했어요"));
  await act(async () => press("도착일엔 관광 후 숙소로 가요"));
  const save = v.tree.root.findAll(
    (n) => n.type === "Text" && n.children.some((c) => typeof c === "string" && c.endsWith(" 숙소로 저장")),
  )[0];
  let n = save;
  while (n && typeof n.props.onPress !== "function") n = n.parent;
  await act(async () => n.props.onPress());
  assert.equal(v.store.trips[0].planning.stays[0].name, "Test Hotel");
  assert.equal(v.store.trips[0].planning.stays[0].luggageDropConfirmed, true);
  assert.equal(v.store.trips[0].planning.stays[0].arrivalPreference, "later");
  const raw = h.raw;
  await act(async () => v.tree.unmount());
  const resumed = await mountScreen(
    harness({ tripId: "paris" }, raw),
    "src/app/trip/[tripId]/plan.tsx",
  );
  assert.equal(
    resumed.store.trips[0].planning.stays[0].arrivalPreference,
    "later",
  );
  assert.equal(
    resumed.store.trips[0].planning.stays[0].luggageDropConfirmed,
    true,
  );
  await act(async () => resumed.tree.unmount());
});
test("screen recording import keeps sampled frames, records an undeployed server, and re-runs into needs-confirmation candidates", async () => {
  let calls = 0;
  const options = {
    photoResult: {
      canceled: false,
      assets: [{ type: "video", uri: "file:///picker/rec.mov", duration: 4000, width: 720, height: 1280 }],
    },
    fetcher: async (url, config) => {
      calls++;
      assert.ok(String(url).endsWith("/extract-places"));
      const body = JSON.parse(config.body);
      assert.equal(body.source.platform, "xiaohongshu");
      assert.equal(body.images[0].data, "AAAA");
      return calls <= 2 // both batches of the first run
        ? { ok: false, status: 404, json: async () => ({}) }
        : {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ name: "Seesaw Coffee 外滩", evidence: "📍Seesaw Coffee 外滩", confidence: "high", imageIds: ["m1"] }],
              screenText: "Seesaw Coffee 外滩",
            }),
          };
    },
  };
  const h = harness({ tripId: "paris" }, null, options);
  const view = await mountScreen(h, "src/app/trip/[tripId]/capture.tsx");
  const before = JSON.stringify(view.store.trips[0].days);
  await act(async () => tapLabel(view, "스크린샷·화면 녹화 고르기"));
  assert.ok(words(view.tree).includes("장면 "));
  await act(async () => tapText(view, "6장에서 장소 찾기"));
  const post = view.store.trips[0].inspirations[0];
  assert.equal(post.platform, "xiaohongshu");
  assert.equal(post.capture.kind, "screen_recording");
  assert.equal(post.capture.media.length, 6);
  assert.ok(post.capture.media.every((m) => m.uri.startsWith("file:///test-documents/capture-sources/")));
  assert.equal(post.capture.extraction.status, "unavailable");
  assert.equal(post.candidates.length, 0);
  const nav = h.navigation.at(-1);
  assert.ok(nav.pathname.endsWith("/inspiration/[postId]"));
  assert.match(nav.params.notice, /아직 연결되지 않았어요/);
  await act(async () => view.tree.unmount());
  const next = harness({ tripId: "paris", postId: post.id }, h.raw, options);
  const reviewed = await mountScreen(next, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  assert.ok(words(reviewed.tree).includes("샤오홍슈"));
  await act(async () => tapText(reviewed, "다시 인식"));
  const saved = reviewed.store.trips[0].inspirations[0];
  assert.equal(saved.capture.extraction.status, "done");
  assert.equal(saved.candidates[0].kind, "screen");
  assert.equal(reviewed.store.trips[0].importedPlaces, undefined);
  assert.equal(JSON.stringify(reviewed.store.trips[0].days), before);
  assert.ok(words(reviewed.tree).includes("Seesaw Coffee 外滩"));
  await act(async () => reviewed.tree.unmount());
});

test("tab opened from the tab bar keeps the trip even without a local tripId param", async () => {
  // expo-router gives tabs no local [tripId]; the URL (global params) still has it.
  const h = harness({ tripId: "paris" }, null, { localParams: {} });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  assert.ok(!words(view.tree).includes("여행 · 저장과 계획"));
  await act(async () => tapLabel(view, "장소 가져오기·추가"));
  await act(async () => tapText(view, "Instagram JSON 가져오기"));
  const nav = h.navigation.at(-1);
  assert.ok(nav.pathname.endsWith("/instagram"));
  assert.equal(nav.params.tripId, "paris");
  await act(async () => view.tree.unmount());
});

test("share inbox: paste a link, review candidates, save to a trip without touching its days", async () => {
  const h = harness({}, null, {
    clipboard: "멜버른 카페\nMarket Lane Coffee\nPatricia Coffee Brewers\nhttps://example.com/mel",
  });
  const view = await mountScreen(h, "src/app/inbox/index.tsx");
  const press = async (text) =>
    act(async () =>
      view.tree.root
        .findAll((n) => n.type === "Text" && n.children.join("").includes(text))[0]
        .parent.props.onPress(),
    );
  await press("복사한 링크 붙여넣기");
  assert.equal(view.inbox.state.items.length, 1);
  assert.match(words(view.tree), /확인할 장소/);
  const item = view.inbox.state.items[0];
  const daysBefore = JSON.stringify(view.store.trips.find((t) => t.id === "paris").days);
  const ids = item.post.candidates.filter((c) => /Coffee/.test(c.name)).map((c) => c.id);
  let r;
  await act(async () => {
    r = view.inbox.toTrip(item.id, ids, "paris");
  });
  assert.equal(r.ok, true);
  const paris = view.store.trips.find((t) => t.id === "paris");
  assert.equal(JSON.stringify(paris.days), daysBefore);
  assert.equal(paris.importedPlaces.filter((p) => p.matchStatus === "needs_confirmation").length, 2);
  await act(async () => {
    view.inbox.toLibrary(item.id, item.post.candidates.filter((c) => !ids.includes(c.id)).map((c) => c.id), "멜버른");
  });
  assert.equal(view.inbox.state.library.length, 1);
  await act(async () => view.tree.unmount());
});

test("share review screen lists candidates, saves to 내 보관함 and offers screenshots for link-only shares", async () => {
  const options = { clipboard: "https://www.instagram.com/reel/C9abcDEF123/?igsh=x" };
  const h = harness({}, null, options);
  const home = await mountScreen(h, "src/app/inbox/index.tsx");
  await act(async () => {
    await home.inbox.receive({ text: "Tokyo cafes\nGlitch Coffee\nKoffee Mameya", via: "typed" });
    await home.inbox.receive({ text: options.clipboard, via: "share" });
  });
  const [linkOnly, textItem] = home.inbox.state.items;
  await act(async () => home.tree.unmount());
  options.localParams = { itemId: textItem.id };
  // The post is read once on open: places, things to buy and tips in one call.
  const asked = [];
  options.fetcher = async (url, config) => {
    asked.push(String(url));
    assert.match(String(url), /\/read-post$/);
    assert.match(JSON.parse(config.body).text, /Glitch Coffee/);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        screenText: "",
        candidates: [{ name: "Glitch Coffee", evidence: "Glitch Coffee", description: "", confidence: "high", imageIds: [] }],
        products: [{ name: "드립백", brand: "Glitch", place: "Glitch Coffee", where: "", note: "선물용", imageIds: [] }],
        tips: [
          { text: "Glitch는 아침 8시 전에 가야 줄이 짧아요", kind: "place", place: "Glitch Coffee" },
          { text: "스이카 카드로 지하철을 타요", kind: "city", place: "" },
        ],
      }),
    };
  };
  const view = await mountScreen(h, "src/app/inbox/[itemId].tsx");
  await act(async () => {});
  assert.equal(asked.length, 1);
  const text = words(view.tree);
  assert.match(text, /Glitch Coffee/);
  assert.match(text, /살 것 1/);
  assert.match(text, /스이카 카드로 지하철을 타요/);
  const saveButton = view.tree.root.findAll((n) => n.type === "Text" && /^내 보관함에 저장$/.test(n.children.join("")))[0];
  await act(async () => saveButton.parent.props.onPress());
  assert.equal(view.inbox.state.library.length, 3);
  assert.equal(view.inbox.state.shopping.length, 1);
  assert.equal(view.inbox.state.shopping[0].place, "Glitch Coffee");
  assert.equal(view.inbox.state.tips.length, 2);
  assert.match(words(view.tree), /장소 3 · 살 것 1 · 꿀팁 2 저장했어요/);
  assert.match(words(view.tree), /이 게시물은 모두 정리했어요/);
  options.fetcher = undefined;
  await act(async () => view.tree.unmount());
  options.localParams = { itemId: linkOnly.id };
  const second = await mountScreen(h, "src/app/inbox/[itemId].tsx");
  assert.match(words(second.tree), /스크린샷 넣기/);
  assert.match(words(second.tree), /SNS 페이지를 대신 열어 읽지 않아요/);
  await act(async () => second.tree.unmount());
});
test("planner flights: pasted booking text fills reviewed flights and saves them", async () => {
  const clipboard = `1: 서울 - 파리 | 2026년 11월 11일
23:55 ICN 인천국제공항 T1
대한항공 KE901 | 일반석
11월 12일
06:20 CDG 파리 샤를드골 공항
2: 파리 - 서울 | 2026년 11월 16일
21:00 CDG 파리 샤를드골 공항
대한항공 KE902
11월 17일
16:00 ICN 인천국제공항`;
  const h = harness({ tripId: "paris", focus: "flights" }, null, { clipboard });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(view, "예약 내역 글자 붙여넣기"));
  await act(async () => tapText(view, "클립보드에서 붙여넣기"));
  assert.ok(words(view.tree).includes("항공편 2개를 찾았어요"));
  assert.ok(words(view.tree).includes("KE901 · ICN → CDG"));
  await act(async () => tapText(view, "선택한 항공편 2개 추가"));
  const flights = view.store.trips[0].planning.flights;
  assert.equal(flights.length, 2);
  assert.deepEqual(
    JSON.parse(JSON.stringify(flights.map((f) => [f.kind, f.date, f.time, f.pending, f.query]))),
    [
      ["arrival", "2026-11-12", "06:20", false, "파리 샤를드골 공항 · CDG"],
      ["departure", "2026-11-16", "21:00", false, "파리 샤를드골 공항 · CDG"],
    ],
  );
  assert.ok(words(view.tree).includes("항공편 2개를 추가하고 저장했어요"));
  await act(async () => view.tree.unmount());
});
test("planner flights: a mid-trip flight proposes city segments the traveler can save", async () => {
  const clipboard = `2026년 11월 12일
06:00 ICN 인천국제공항
대한항공 KE901
11:00 CDG 파리 샤를드골 공항
2026년 11월 14일
10:00 ORY 파리 오를리 공항
에어프랑스 AF7700
11:30 NCE 니스 공항
2026년 11월 16일
18:00 NCE 니스 공항
22:00 ICN 인천국제공항`;
  const h = harness({ tripId: "paris", setup: "1" }, null, { clipboard });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  assert.ok(words(view.tree).includes("항공편과 숙소를 입력할까요?"));
  await act(async () => tapText(view, "예약 내역 글자 붙여넣기"));
  await act(async () => tapText(view, "클립보드에서 붙여넣기"));
  assert.ok(words(view.tree).includes("항공편 3개를 찾았어요"));
  await act(async () => tapText(view, "선택한 항공편 3개 추가"));
  const flights = view.store.trips[0].planning.flights;
  assert.deepEqual(JSON.parse(JSON.stringify(flights.map((f) => f.kind))), ["arrival", "transfer", "departure"]);
  assert.ok(words(view.tree).includes("항공편대로 도시 구간을 나눌까요?"));
  await act(async () => tapText(view, "이대로 구간 저장"));
  const t = view.store.trips[0];
  assert.deepEqual(
    JSON.parse(JSON.stringify(t.segments.map((s) => [s.city, s.start, s.end]))),
    [
      ["Paris", "2026-11-12", "2026-11-14"],
      ["Nice", "2026-11-14", "2026-11-16"],
    ],
  );
  assert.equal(t.city, "Paris");
  await act(async () => tapText(view, "나중에 입력하기"));
  assert.equal(h.navigation.at(-1).pathname, "/trip/[tripId]");
  await act(async () => view.tree.unmount());
});
test("saved flights show as boarding passes; kind changes and deletes save immediately", async () => {
  const clipboard = `2026년 11월 12일\n06:00 ICN 인천국제공항\n대한항공 KE901\n11:00 CDG 파리 샤를드골 공항`;
  const h = harness({ tripId: "paris", focus: "flights" }, null, { clipboard });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(view, "예약 내역 글자 붙여넣기"));
  await act(async () => tapText(view, "클립보드에서 붙여넣기"));
  await act(async () => tapText(view, "선택한 항공편 1개 추가"));
  const text = words(view.tree);
  assert.ok(text.includes("BOARDING PASS"));
  assert.ok(text.includes("KE901"));
  assert.ok(text.includes("서울 인천") && text.includes("CDG"));
  assert.equal(view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "항공편 1 출발 공항").length, 0);
  const radio = (label) => view.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === label)[0];
  await act(async () => radio("KE901 여행 끝").props.onPress());
  let f = view.store.trips[0].planning.flights[0];
  assert.equal(f.kind, "departure");
  assert.equal(f.date, "2026-11-12");
  assert.equal(f.time, "06:00");
  assert.ok(words(view.tree).includes("바꿔 저장했어요"));
  await act(async () => tapText(view, "수정"));
  assert.equal(view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "항공편 1 출발 공항").length, 1);
  await act(async () => tapText(view, "이 항공편 저장"));
  assert.ok(words(view.tree).includes("계획에 저장했어요"));
  await act(async () => radio("KE901 삭제").props.onPress());
  assert.equal(view.store.trips[0].planning.flights.length, 0);
  await act(async () => view.tree.unmount());
});

test("an imported place gets a pre-filled, editable memo under its name", async () => {
  const options = {};
  const h = harness({ tripId: "paris" }, null, options);
  const setup = await mountScreen(h, "src/app/inbox/index.tsx");
  let placeId;
  let r;
  await act(async () => {
    r = await setup.inbox.receive({ text: "파리\nCafé Kitsuné Palais Royal\n정원 보이는 자리 추천", via: "typed" });
  });
  await act(async () => {
    const item = setup.inbox.state.items.find((i) => i.id === r.itemId);
    const ids = item.post.candidates.filter((c) => /Kitsun/.test(c.name)).map((c) => c.id);
    placeId = setup.store.importShared("paris", item.post, ids).placeIds[0];
  });
  await act(async () => setup.tree.unmount());
  options.localParams = { tripId: "paris", placeId };
  const view = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  const press = async (text) =>
    act(async () =>
      view.tree.root
        .findAll((n) => n.type === "Text" && n.children.join("").includes(text))[0]
        .parent.props.onPress(),
    );
  // The caption's own words were pre-filled; the user edits them.
  assert.equal(
    view.store.trips.find((t) => t.id === "paris").importedPlaces.find((p) => p.id === placeId).note,
    "정원 보이는 자리 추천",
  );
  // Address not confirmed yet: the memo sits in the address form, pre-filled, and saves with it.
  const field = () =>
    view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "장소 메모")[0];
  assert.equal(field().props.value, "정원 보이는 자리 추천");
  await act(async () => field().props.onChangeText("친구 추천 · 정원 쪽 자리"));
  await press("검색에 없으면 주소 직접 입력");
  const address = view.tree.root.findAll(
    (n) => n.type === "TextInput" && n.props.accessibilityLabel === "확인할 지도 검색어",
  )[0];
  await act(async () => address.props.onChangeText("51 Galerie de Montpensier, 75001 Paris"));
  await act(async () => tapText(view, "이 주소로 확인"));
  const saved = view.store.trips.find((t) => t.id === "paris").importedPlaces.find((p) => p.id === placeId);
  assert.equal(saved.matchStatus, "confirmed");
  assert.equal(saved.note, "친구 추천 · 정원 쪽 자리");
  // Once confirmed, the memo shows under the name and can be edited there.
  assert.match(words(view.tree), /메모 수정/);
  await press("메모 수정");
  await act(async () => field().props.onChangeText("수정한 메모"));
  await press("메모 저장");
  assert.equal(
    view.store.trips.find((t) => t.id === "paris").importedPlaces.find((p) => p.id === placeId).note,
    "수정한 메모",
  );
  await act(async () => view.tree.unmount());
});

test("posts resume one at a time: home shows what is left, skip and save move to the next post", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram(
      "paris",
      Array.from({ length: 4 }, (_, i) => ({
        id: `r${i}`, url: `https://instagram.com/p/Resume${i}/`, name: `Resume post ${i}`, caption: `Resume Cafe ${i}`,
        owner: "", username: "", collection: "Test", category: "카페",
        candidates: [{ id: `rc${i}`, name: `Resume Cafe ${i}`, kind: "manual", confidence: "medium" }],
      })),
    ),
  );
  const posts = base.store.trips[0].inspirations;
  // Saving a place from the first post counts it as seen.
  await act(async () => base.store.confirmInstagram("paris", [{ postId: posts[0].id, candidateId: posts[0].candidates[0].id }]));
  const raw = seed.raw;
  await act(async () => base.tree.unmount());

  const homeH = harness({ tripId: "paris" }, raw);
  const home = await mountScreen(homeH, "src/app/trip/[tripId]/(tabs)/index.tsx");
  assert.ok(words(home.tree).includes(`안 본 게시물 ${posts.length - 1}`));
  await act(async () => tapText(home, `안 본 게시물 ${posts.length - 1}`));
  assert.deepEqual(JSON.parse(JSON.stringify(homeH.navigation.at(-1).params)), { tripId: "paris", postId: posts[1].id, review: "1" });
  await act(async () => home.tree.unmount());

  // Post 2: no place → skip; it is remembered and the next unseen post opens.
  const h2 = harness({ tripId: "paris", postId: posts[1].id, review: "1" }, raw);
  const v2 = await mountScreen(h2, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  assert.ok(words(v2.tree).includes(`2 / ${posts.length}`));
  await act(async () => tapText(v2, "장소 없음 · 넘기기"));
  assert.equal(v2.store.trips[0].inspirations[1].reviewed, "skipped");
  assert.equal(h2.navigation.at(-1).params.postId, posts[2].id);
  const raw2 = h2.raw;
  await act(async () => v2.tree.unmount());

  // Post 3: pick its place → "1곳 저장 · 다음" saves without leaving for the place screen.
  const h3 = harness({ tripId: "paris", postId: posts[2].id, review: "1" }, raw2);
  const v3 = await mountScreen(h3, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  await act(async () => v3.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityRole === "checkbox")[0].props.onPress());
  await act(async () => tapText(v3, "1곳 저장 · 다음 ›"));
  assert.ok(v3.store.trips[0].importedPlaces.some((p) => p.sourcePostIds.includes(posts[2].id)));
  assert.equal(h3.navigation.at(-1).params.postId, posts[3].id);
  const { reviewProgress } = h3.load("src/inspirationProgress.ts");
  assert.equal(reviewProgress(v3.store.trips[0]).left.length, 1);
  await act(async () => v3.tree.unmount());
});

test("a reel's places: several names typed at once are saved together and the post counts as seen", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "reel1", url: "https://www.instagram.com/reel/Abc123/", name: "파리 카페 투어 릴스", caption: "카페 투어 🎥", owner: "", username: "", collection: "Test", category: "카페", candidates: [] },
      { id: "reel2", url: "https://www.instagram.com/p/Next1/", name: "다음 게시물", caption: "Next Cafe", owner: "", username: "", collection: "Test", category: "카페", candidates: [] },
    ]),
  );
  const posts = base.store.trips[0].inspirations;
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const h = harness({ tripId: "paris", postId: posts[0].id, review: "1" }, raw);
  const v = await mountScreen(h, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  // A reel offers attaching a screen recording.
  assert.ok(words(v.tree).includes("화면 녹화·스크린샷 붙이기"));
  const field = v.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "게시물의 장소 이름")[0];
  await act(async () => field.props.onChangeText("1. Cafe Kitsune\n2. Boot Cafe\n- Ten Belles"));
  await act(async () => tapText(v, "3곳 저장"));
  const saved = v.store.trips[0].importedPlaces.filter((p) => p.sourcePostIds.includes(posts[0].id)).map((p) => p.name);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), ["Cafe Kitsune", "Boot Cafe", "Ten Belles"]);
  // Seen now: the bottom bar offers the next post, and it is no longer left to review.
  assert.ok(words(v.tree).includes("다음 게시물"));
  const { reviewProgress } = h.load("src/inspirationProgress.ts");
  assert.equal(reviewProgress(v.store.trips[0]).left.length, 1);
  await act(async () => v.tree.unmount());
});


test("tapping a city's 숙소 없음 opens that city's stay sheet even when the planner was left on a later step", async () => {
  const maker = harness({ tripId: "paris" });
  const made = await mountScreen(maker, "src/app/trip/[tripId]/(tabs)/index.tsx");
  let id;
  await act(async () => { id = made.store.create("Later", "Rome", "2030-03-01", "2030-03-04", "Italy"); });
  const { defaultConditions } = maker.load("src/planner.ts");
  const fresh = made.store.trips.find((t) => t.id === id);
  await act(async () => made.store.savePlanning(id, { ...defaultConditions(fresh), wizardStep: 1 }));
  const raw0 = maker.raw;
  await act(async () => made.tree.unmount());
  const seed = harness({ tripId: id }, raw0);
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/index.tsx");
  const trip = base.store.trips.find((t) => t.id === id);
  await act(async () => tapText(base, "＋ 숙소 추가"));
  const params = JSON.parse(JSON.stringify(seed.navigation.at(-1).params));
  assert.equal(params.focus, "stays");
  assert.equal(params.date, trip.start);
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const h = harness(params, raw);
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  assert.ok(!words(v.tree).includes("미배치 장소 모두 선택"));
  assert.ok(words(v.tree).includes(" 숙소로 저장"));
  await act(async () => v.tree.unmount());
});

test("a place picked twice can be swiped out of 가고 싶은 곳 and put back with 되돌리기", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "dup1", url: "https://instagram.com/p/Dup1/", name: "카페", caption: "Cafe Kitsune\nKitsune Cafe", owner: "", username: "", collection: "Test", category: "카페",
        candidates: [{ id: "k1", name: "Cafe Kitsune", kind: "manual", confidence: "medium" }, { id: "k2", name: "Kitsune Cafe", kind: "manual", confidence: "medium" }] },
    ]),
  );
  const post = base.store.trips[0].inspirations.find((p) => p.name === "카페");
  await act(async () => base.store.confirmInstagram("paris", [{ postId: post.id, candidateId: "k1" }, { postId: post.id, candidateId: "k2" }]));
  const dupe = base.store.trips[0].importedPlaces.find((p) => p.name === "Kitsune Cafe");
  const before = base.store.trips[0].candidates.length;
  const row = base.tree.root.findAll((n) => n.props && n.props.accessibilityLabel === "Kitsune Cafe" && typeof n.props.onRemove === "function")[0];
  assert.ok(row, "swipe row for the duplicate");
  await act(async () => row.props.onRemove());
  assert.equal(base.store.trips[0].candidates.length, before - 1);
  assert.ok(!base.store.trips[0].importedPlaces.some((p) => p.id === dupe.id));
  assert.ok(words(base.tree).includes("되돌리기"));
  await act(async () => tapText(base, "되돌리기"));
  assert.equal(base.store.trips[0].candidates.length, before);
  assert.ok(base.store.trips[0].importedPlaces.some((p) => p.id === dupe.id));
  await act(async () => base.tree.unmount());
});

test("long-press edit mode and the place screen button both take a place out", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "dup2", url: "https://instagram.com/p/Dup2/", name: "빵집", caption: "Du Pain\nDu Pain et des Idees", owner: "", username: "", collection: "Test", category: "카페",
        candidates: [{ id: "d1", name: "Du Pain", kind: "manual", confidence: "medium" }, { id: "d2", name: "Du Pain et des Idees", kind: "manual", confidence: "medium" }] },
    ]),
  );
  const post = base.store.trips[0].inspirations.find((p) => p.name === "빵집");
  await act(async () => base.store.confirmInstagram("paris", [{ postId: post.id, candidateId: "d1" }, { postId: post.id, candidateId: "d2" }]));
  const before = base.store.trips[0].candidates.length;
  const opener = base.tree.root.findAll((n) => n.props && n.props.accessibilityLabel === "Du Pain 저장 장소 열기" && typeof n.props.onLongPress === "function")[0];
  assert.ok(opener, "row accepts a long press");
  await act(async () => opener.props.onLongPress());
  assert.ok(words(base.tree).includes("빼려는 장소의 − 를 누르세요"));
  const minus = base.tree.root.findAll((n) => n.props && n.props.accessibilityLabel === "Du Pain 빼기" && n.props.accessibilityRole === "button" && typeof n.props.onPress === "function");
  assert.ok(minus.length, "edit mode shows a − button");
  await act(async () => minus[minus.length - 1].props.onPress());
  assert.equal(base.store.trips[0].candidates.length, before - 1);
  assert.ok(words(base.tree).includes("되돌리기"));
  await act(async () => base.tree.unmount());

  const other = base.store.trips[0].importedPlaces.find((p) => p.name === "Du Pain et des Idees");
  const ph = harness({ tripId: "paris", placeId: other.id }, seed.raw);
  const place = await mountScreen(ph, "src/app/trip/[tripId]/place/[placeId].tsx");
  await act(async () => openMore(place));
  const button = place.tree.root.findAll((n) => n.props && n.props.accessibilityLabel === "Du Pain et des Idees 가고 싶은 곳에서 빼기" && typeof n.props.onPress === "function")[0];
  assert.ok(button, "place screen has a remove button at the bottom");
  await act(async () => button.props.onPress());
  assert.ok(!place.store.trips[0].candidates.includes(other.id));
  assert.equal(ph.load("src/candidateUndo.ts").takePendingUndo().text, "‘Du Pain et des Idees’을 뺐어요");
  await act(async () => place.tree.unmount());
});

test("taking a stop off the itinerary sends it back to 가고 싶은 곳 and undo restores both", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const me = h.load("src/manualEditing.ts");
  const trip = view.store.trips[0];
  const chatStop = { id: "chat-x", time: "21:00", name: "Bar Test", location: { label: "Bar Test", query: "1 Rue Test, Paris", description: "" } };
  const meal = { id: "meal-x", time: "12:00", name: "점심", anchorKey: "meal-2026-11-12" };
  const withExtra = trip.days.map((d, i) => (i ? d : { ...d, items: [...d.items, meal, chatStop] }));
  await act(async () => view.store.applyChatDays("paris", withExtra, me.editSnapshot(trip)));
  const before = view.store.trips[0];
  const removed = [meal, chatStop];
  const after = before.days.map((d, i) => (i ? d : { ...d, items: d.items.filter((e) => !removed.some((r) => r.id === e.id)) }));
  await act(async () => view.store.applyChatDays("paris", after, me.editSnapshot(before), removed));
  const t = view.store.trips[0];
  const back = t.importedPlaces.find((p) => p.id === "returned-chat-x");
  assert.equal(back.name, "Bar Test");
  assert.equal(back.query, "1 Rue Test, Paris");
  assert.equal(back.matchStatus, "confirmed");
  assert.ok(t.candidates.includes("returned-chat-x"));
  assert.equal(t.importedPlaces.some((p) => p.name === "점심"), false);
  assert.equal(t.days[0].items.some((e) => e.id === "chat-x"), false);
  await act(async () => view.store.undoManualEdit("paris"));
  const u = view.store.trips[0];
  assert.ok(u.days[0].items.some((e) => e.id === "chat-x"));
  assert.equal(u.candidates.includes("returned-chat-x"), false);
  await act(async () => view.tree.unmount());
});

test("opening the app during a trip goes straight to today's itinerary", async () => {
  const h = harness({});
  const view = await mountScreen(h, "src/app/index.tsx");
  // The harness clock is 2026-11-14, inside the Paris trip (11-12 to 11-16).
  const to = view.tree.root.findAll((n) => n.type === "Redirect")[0].props.href;
  assert.equal(to.pathname, "/trip/[tripId]/itinerary");
  assert.equal(JSON.stringify(to.params), JSON.stringify({ tripId: "paris", date: "2026-11-14" }));
  await act(async () => view.tree.unmount());
});

test("capture screen: a copied Instagram link is saved and opened for review with this trip chosen", async () => {
  const h = harness({ tripId: "paris" }, null, { clipboard: "https://www.instagram.com/p/ABC123/ 멜버른 카페" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/capture.tsx");
  await act(async () => tapLabel(view, "복사한 인스타 링크 붙여넣기"));
  const nav = h.navigation.at(-1);
  assert.ok(nav.pathname.endsWith("/inbox/[itemId]"));
  assert.equal(nav.params.tripId, "paris");
  assert.equal(view.inbox.state.items.length, 1);
  await act(async () => view.tree.unmount());
});
test("saved places: every way to import opens from the + button that stays over the list", async () => {
  const options = { clipboard: "" };
  const h = harness({ tripId: "paris" }, null, options);
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const open = () => act(async () => tapLabel(view, "장소 가져오기·추가"));
  // The button is outside the list, so it never scrolls away; nothing is left at the list's end.
  const list = view.tree.root.findByType("FlatList");
  assert.equal(list.findAll((n) => n.props.accessibilityLabel === "장소 가져오기·추가").length, 0);
  assert.equal(list.props.ListFooterComponent, undefined);
  assert.ok(!words(view.tree).includes("스크린샷 · 화면 녹화에서 찾기"));
  await open();
  await act(async () => tapText(view, "스크린샷 · 화면 녹화에서 찾기"));
  assert.ok(h.navigation.at(-1).pathname.endsWith("/capture"));
  assert.equal(view.tree.root.findAllByType("Modal").length, 0);
  await open();
  await act(async () => tapText(view, "이름으로 찾아 추가"));
  assert.equal(h.navigation.at(-1).params.tab, "manual");
  // Nothing copied: the sheet stays open and says what to do.
  const before = h.navigation.length;
  await open();
  await act(async () => tapText(view, "복사한 인스타 링크 붙여넣기"));
  assert.equal(h.navigation.length, before);
  assert.ok(words(view.tree).includes("복사한 링크가 없어요"));
  options.clipboard = "https://www.instagram.com/p/ABC123/ 멜버른 카페";
  await act(async () => tapText(view, "복사한 인스타 링크 붙여넣기"));
  assert.ok(h.navigation.at(-1).pathname.endsWith("/inbox/[itemId]"));
  assert.equal(h.navigation.at(-1).params.tripId, "paris");
  assert.equal(view.tree.root.findAllByType("Modal").length, 0);
  await act(async () => view.tree.unmount());
});
test("the + sheet saves a one-line description and the timeline shows it as typed", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const QuickAdd = h.load("src/quickAddUI.tsx").QuickAdd;
  const trip = view.store.trips[0];
  let saved;
  let sheet;
  await act(async () => {
    sheet = create(React.createElement(QuickAdd, { trip, day: trip.days[0], onSave: (days) => ((saved = days), "") }));
  });
  const field = (label) => sheet.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === label)[0];
  const nameInput = sheet.root.findAll((n) => n.type === "TextInput")[0];
  await act(async () => nameInput.props.onChangeText("Coles"));
  await act(async () => field("한 줄 설명").props.onChangeText("숙소에서 도보 5분, 물 사기"));
  const add = sheet.root.findAll((n) => n.type === "Text" && n.children.join("") === "‘Coles’ 이름만 추가")[0].parent;
  await act(async () => add.props.onPress());
  assert.equal(saved[0].items.find((e) => e.name === "Coles").note, "숙소에서 도보 5분, 물 사기");
  const snap = h.load("src/manualEditing.ts").editSnapshot(trip);
  await act(async () => assert.equal(view.store.applyChatDays("paris", saved, snap).ok, true));
  await unfold(view);
  assert.ok(words(view.tree).includes("숙소에서 도보 5분, 물 사기"));
  await act(async () => { sheet.unmount(); view.tree.unmount(); });
});

test("a post with many places: confirming one moves to the next, and the list shows how far you got", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const names = ["List Cafe A", "List Cafe B", "List Cafe C"];
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "list", url: "https://instagram.com/p/ListPost/", name: "카페 3곳", caption: "", owner: "", username: "", collection: "Test", category: "카페",
        candidates: names.map((name, i) => ({ id: `l${i}`, name, kind: "manual", confidence: "medium" })) },
    ]),
  );
  const postId = base.store.trips[0].inspirations[0].id;
  await act(async () => base.store.confirmInstagram("paris", names.map((_, i) => ({ postId, candidateId: `l${i}` }))));
  const [a, b, c] = base.store.trips[0].importedPlaces.map((p) => p.id);
  await act(async () => base.tree.unmount());

  // Opened from the saved list (no post given): the post is still recognised.
  const ph = harness({ tripId: "paris", placeId: b }, seed.raw);
  const place = await mountScreen(ph, "src/app/trip/[tripId]/place/[placeId].tsx");
  assert.ok(words(place.tree).includes("주소 확인 0 / 3"));
  await act(async () => tapText(place, "나중에 하고 다음 장소 보기 ›"));
  assert.equal(ph.navigation.at(-1).params.placeId, c);
  assert.equal(place.store.trips[0].importedPlaces.filter((p) => p.matchStatus === "confirmed").length, 0);
  await act(async () => tapText(place, "검색에 없으면 주소 직접 입력"));
  await act(async () =>
    place.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "확인할 지도 검색어").props.onChangeText("2 Test Road, Paris"),
  );
  await act(async () => tapText(place, "이 주소로 확인"));
  assert.equal(place.store.trips[0].importedPlaces[1].matchStatus, "confirmed");
  assert.equal(ph.navigation.at(-1).params.placeId, c);
  assert.equal(ph.navigation.at(-1).params.postId, postId);
  assert.match(ph.navigation.at(-1).params.notice, /List Cafe B.*확인했어요/);
  await act(async () => place.tree.unmount());

  const h = harness({ tripId: "paris", postId }, ph.raw);
  const post = await mountScreen(h, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  assert.ok(words(post.tree).includes("주소 확인 1 / 3"));
  assert.ok(words(post.tree).includes("2 Test Road, Paris"));
  await act(async () => tapText(post, "이어서 주소 확인하기 →"));
  assert.equal(h.navigation.at(-1).params.placeId, a);
  await act(async () => post.tree.unmount());

  // From the last one it wraps back to the skipped one; when none is left there is no next.
  const { nextToConfirm } = h.load("src/addressCheck.ts");
  const trip = post.store.trips[0];
  assert.equal(nextToConfirm(trip, postId, c).id, a);
  const all = { ...trip, importedPlaces: trip.importedPlaces.map((p) => ({ ...p, matchStatus: "confirmed" })) };
  assert.equal(nextToConfirm(all, postId, c), undefined);
});

test("one place split over several caption lines: tick, merge, undo and save from the bottom bar", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const names = ["Camberwell Market", "12월 첫째 주", "로컬 느낌 마켓", "Geelong Market", "바다 야시장", "팔로우하고 정보 얻기"];
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "m1", url: "https://www.instagram.com/p/Merge1/", name: "마켓 모음", caption: names.map((n) => "✔️ " + n).join("\n"),
        owner: "", username: "", collection: "Test", category: "쇼핑",
        candidates: names.map((name, i) => ({ id: `n${i}`, name, kind: "caption", confidence: "medium" })) },
    ]),
  );
  const postId = base.store.trips[0].inspirations[0].id;
  await act(async () => base.tree.unmount());
  const h = harness({ tripId: "paris", postId }, seed.raw);
  const v = await mountScreen(h, "src/app/trip/[tripId]/inspiration/[postId].tsx");
  const box = (name) => v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityRole === "checkbox" && n.props.accessibilityLabel === name)[0];
  const tap = async (...list) => { for (const n of list) await act(async () => box(n).props.onPress()); };
  const mergeAs = (name) => act(async () => v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === `${name} 이름으로 합치기`)[0].props.onPress());
  const left = () => v.store.trips[0].inspirations[0].candidates.map((c) => c.name).join("|");

  assert.equal(words(v.tree).includes("하나로 합치기"), false);
  await tap(names[0]);
  assert.equal(box(names[0]).props.accessibilityState.checked, true);
  assert.equal(words(v.tree).includes("하나로 합치기"), false);
  await tap(names[1], names[2]);
  assert.ok(words(v.tree).includes("3개 골랐어요"));
  await act(async () => tapText(v, "하나로 합치기"));
  await mergeAs(names[0]);
  assert.equal(left(), [names[0], names[3], names[4], names[5]].join("|"));

  // Undo gives the lines and the ticks back.
  await act(async () => tapText(v, "되돌리기"));
  assert.equal(left(), names.join("|"));
  assert.ok(words(v.tree).includes("3개 골랐어요"));
  await act(async () => tapText(v, "하나로 합치기"));
  await mergeAs(names[0]);

  // The ticks are cleared, so the next place can be merged straight away; then both save at once.
  assert.equal(box(names[0]).props.accessibilityState.checked, false);
  await tap(names[3], names[4]);
  await act(async () => tapText(v, "하나로 합치기"));
  await mergeAs(names[3]);
  await act(async () => tapText(v, "합친 2곳 저장하고 주소 확인 →"));
  const saved = v.store.trips[0].importedPlaces;
  assert.deepEqual([...saved.map((p) => p.name)], [names[0], names[3]]);
  // Merged lines are in the memo once, not again from the caption.
  assert.equal(saved[0].note.split("12월 첫째 주").length - 1, 1);
  assert.equal(h.navigation.at(-1).params.placeId, saved[0].id);
  assert.equal(left().includes(names[5]), true);
  await act(async () => v.tree.unmount());
});

test("a single place action is shown directly, and a place taken out by mistake can be put back", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram("paris", [
      { id: "two", url: "https://instagram.com/p/TwoPost/", name: "두 곳", caption: "", owner: "", username: "", collection: "Test", category: "카페",
        candidates: ["Undo Cafe A", "Undo Cafe B"].map((name, i) => ({ id: `u${i}`, name, kind: "manual", confidence: "medium" })) },
    ]),
  );
  const postId = base.store.trips[0].inspirations[0].id;
  await act(async () => base.store.confirmInstagram("paris", ["u0", "u1"].map((candidateId) => ({ postId, candidateId }))));
  const [a, b] = base.store.trips[0].importedPlaces.map((p) => p.id);
  await act(async () => base.tree.unmount());
  const params = { tripId: "paris", placeId: a };
  const h = harness(params, seed.raw);
  const first = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  assert.equal(first.tree.root.findAll((n) => n.props && n.props.accessibilityLabel === "더 보기").length, 0);
  await act(async () => tapText(first, "가고 싶은 곳에서 빼기"));
  assert.ok(!first.store.trips[0].candidates.includes(a));
  assert.equal(h.navigation.at(-1).params.placeId, b);
  Object.assign(params, h.navigation.at(-1).params);
  await act(async () => first.tree.unmount());
  const next = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  await act(async () => tapText(next, "되돌리기"));
  assert.ok(next.store.trips[0].candidates.includes(a));
  assert.equal(h.navigation.at(-1).params.placeId, a);
  await act(async () => next.tree.unmount());
});

const bbqPost = {
  id: "bbq", url: "https://www.instagram.com/p/Bbq1/", name: "[저장•공유] 호주인 승객께 직접 들은 호주 로컬 꿀팁 푼다,,🇦🇺",
  caption: "공원 BBQ 그릴 무료 이용법\n① 울월스(Woolworths)에서 고기랑 반찬 사기\n③ 구글맵에 ‘public bbq’ 검색\nThisbowl\n호주 직장인 점메추 맛집\nWhittaker’s 초콜릿\n맛 추천: Berry & Biscuit / Coconut\nByron Bay Cookies\n선물용 추천",
  owner: "", username: "", collection: "호주시드니", category: "맛집·카페",
};
const bbqReading = {
  screenText: "",
  places: [],
  candidates: [{ name: "Thisbowl", evidence: "Thisbowl", description: "호주 직장인 점메추 맛집", confidence: "high", imageIds: [] }],
  products: [
    { name: "초콜릿", brand: "Whittaker’s", place: "", where: "울월스", note: "맛 추천: Berry & Biscuit / Coconut", imageIds: [] },
    { name: "Byron Bay Cookies", brand: "", place: "", where: "", note: "선물용 추천", imageIds: [] },
  ],
  tips: [
    { text: "구글맵에서 public bbq를 검색하면 무료 그릴을 찾을 수 있어요", kind: "city", place: "" },
    { text: "Thisbowl은 Glass Noodle로 바꿔 주문해 보세요", kind: "place", place: "Thisbowl" },
  ],
};
async function seedBbq() {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const { extractCandidates } = seed.load("src/instagram.ts");
  await act(async () => base.store.importInstagram("paris", [{ ...bbqPost, candidates: extractCandidates(bbqPost.caption) }]));
  const post = base.store.trips[0].inspirations[0];
  await act(async () => base.tree.unmount());
  return { raw: seed.raw, post };
}
const inspirationScreen = "src/app/trip/[tripId]/inspiration/[postId].tsx";

test("an imported post is split into places, things to buy and tips, and saved in one tap", async () => {
  const { raw, post } = await seedBbq();
  const asked = [];
  const options = {
    fetcher: async (url, config) => {
      asked.push(JSON.parse(config.body));
      assert.match(String(url), /\/read-post$/);
      return { ok: true, status: 200, json: async () => bbqReading };
    },
  };
  const h = harness({ tripId: "paris", postId: post.id }, raw, options);
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  assert.equal(asked.length, 1);
  assert.match(asked[0].text, /Byron Bay Cookies/);
  const text = words(v.tree);
  assert.match(text, /장소 1/);
  assert.match(text, /살 것 2/);
  assert.match(text, /꿀팁 2/);
  // Caption lines are not offered as places, but stay one tap away and stay on the post.
  assert.doesNotMatch(text, /③ 구글맵에/);
  await act(async () => tapText(v, "캡션 줄에서 직접 고르기"));
  assert.match(words(v.tree), /③ 구글맵에/);
  await act(async () => tapText(v, "나눈 목록으로 돌아가기"));
  await act(async () => tapText(v, "5개 저장"));
  assert.match(words(v.tree), /장소 1 · 살 것 2 · 꿀팁 2 저장했어요/);
  const trip = v.store.trips[0];
  const place = trip.importedPlaces.find((p) => p.name === "Thisbowl");
  assert.ok(place.sourcePostIds.includes(post.id));
  assert.match(place.note, /Glass Noodle/);
  assert.equal(trip.inspirations.length, 1);
  assert.equal(trip.inspirations[0].caption, post.caption);
  assert.ok(post.candidates.every((c) => trip.inspirations[0].candidates.some((x) => x.id === c.id)));
  assert.deepEqual(JSON.parse(JSON.stringify(v.inbox.state.shopping.map((s) => s.tripId))), ["paris", "paris"]);
  assert.equal(v.inbox.state.tips.length, 2);
  // The reading is not listed or counted among shared posts, and the stored inbox still loads.
  const ib = h.load("src/inbox.ts");
  assert.equal(ib.sharedItems(v.inbox.state).length, 0);
  assert.equal(ib.inboxCounts(v.inbox.state).to_review, 0);
  assert.ok(ib.validInbox(JSON.parse(JSON.stringify(v.inbox.state))));
  await act(async () => v.tree.unmount());
});

test("review mode: a post with only things to buy counts as seen and moves on; it can also be passed", async () => {
  const { raw, post } = await seedBbq();
  const options = {
    fetcher: async () => ({ ok: true, status: 200, json: async () => ({ ...bbqReading, candidates: [], tips: [] }) }),
  };
  const h = harness({ tripId: "paris", postId: post.id, review: "1" }, raw, options);
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  assert.match(words(v.tree), /넘기기/);
  await act(async () => tapText(v, "2개 저장 · 다음 ›"));
  assert.equal(v.store.trips[0].inspirations[0].reviewed, "saved");
  assert.equal(v.inbox.state.shopping.length, 2);
  assert.equal((v.store.trips[0].importedPlaces || []).length, 0);
  assert.equal(h.navigation.length, 1);
  await act(async () => v.tree.unmount());
});

test("when the reader is unreachable the caption lines still work; a finished post is not read on its own", async () => {
  const { raw, post } = await seedBbq();
  let calls = 0;
  const options = { fetcher: async () => { calls++; return { ok: false, status: 500, json: async () => ({}) }; } };
  const h = harness({ tripId: "paris", postId: post.id }, raw, options);
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  assert.equal(calls, 1);
  assert.match(words(v.tree), /③ 구글맵에/);
  assert.match(words(v.tree), /장소·살 것·꿀팁으로 나누기/);
  await act(async () => v.store.markPostReviewed("paris", post.id, "skipped"));
  const raw2 = h.raw;
  await act(async () => v.tree.unmount());
  const h2 = harness({ tripId: "paris", postId: post.id }, raw2, options);
  const v2 = await mountScreen(h2, inspirationScreen);
  await act(async () => {});
  assert.equal(calls, 1);
  await act(async () => tapText(v2, "장소·살 것·꿀팁으로 나누기"));
  assert.equal(calls, 2);
  await act(async () => v2.tree.unmount());
});

test("rows merged by hand can be kept as things to buy or tips, kind by kind", async () => {
  const { raw, post } = await seedBbq();
  const h = harness({ tripId: "paris", postId: post.id, review: "1" }, raw, { fetcher: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  const press = (label) =>
    act(async () => v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === label)[0].props.onPress());
  await press("Whittaker’s 초콜릿");
  await press("맛 추천: Berry & Biscuit / Coconut");
  await act(async () => tapText(v, "하나로 합치기"));
  await press("Whittaker’s 초콜릿 이름으로 합치기");
  await press("공원 BBQ 그릴 무료 이용법");
  await press("③ 구글맵에 ‘public bbq’ 검색");
  await act(async () => tapText(v, "하나로 합치기"));
  await press("공원 BBQ 그릴 무료 이용법 이름으로 합치기");
  // Only the ticked row goes with the chosen kind; the other merged one waits.
  await press("공원 BBQ 그릴 무료 이용법");
  await press("꿀팁(으)로 저장");
  await act(async () => tapText(v, "꿀팁 1개 저장"));
  assert.equal(v.inbox.state.tips.length, 1);
  assert.match(v.inbox.state.tips[0].text, /공원 BBQ 그릴 무료 이용법\n.*public bbq/);
  assert.equal(v.inbox.state.tips[0].tripId, "paris");
  await press("살 것(으)로 저장");
  await act(async () => tapText(v, "살 것 1개 저장"));
  assert.equal(v.inbox.state.shopping[0].name, "Whittaker’s 초콜릿");
  assert.match(v.inbox.state.shopping[0].note, /Berry & Biscuit/);
  assert.equal((v.store.trips[0].importedPlaces || []).length, 0);
  assert.equal(v.store.trips[0].inspirations[0].reviewed, "saved");
  // Saved rows leave the list; the rest of the caption stays, and the next post is one tap away.
  assert.equal(v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === "Whittaker’s 초콜릿").length, 0);
  assert.match(words(v.tree), /Byron Bay Cookies/);
  await act(async () => tapText(v, "완료 · 다음 게시물"));
  assert.equal(v.store.trips[0].inspirations[0].reviewed, "saved");
  assert.ok(h.load("src/inbox.ts").validInbox(JSON.parse(JSON.stringify(v.inbox.state))));
  await act(async () => v.tree.unmount());
});

test("a post merged by hand before the update still splits, and the merged rows stay", async () => {
  const { raw, post } = await seedBbq();
  const h0 = harness({ tripId: "paris" }, raw);
  const base = await mountScreen(h0, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const [a, b] = ["Byron Bay Cookies", "선물용 추천"].map((n) => post.candidates.find((c) => c.name === n).id);
  await act(async () => base.store.mergePostCandidates("paris", post.id, a, [a, b]));
  const merged = h0.raw;
  await act(async () => base.tree.unmount());
  const h = harness({ tripId: "paris", postId: post.id }, merged, { fetcher: async () => ({ ok: true, status: 200, json: async () => bbqReading }) });
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  assert.match(words(v.tree), /살 것 2/);
  assert.equal(v.store.trips[0].inspirations[0].candidates.find((c) => c.id === a).description, "선물용 추천");
  await act(async () => v.tree.unmount());
});

test("a carousel's screen text: app chrome and repeated frames go, every slide stays", () => {
  const h = harness({});
  const { tidyScreenText } = h.load("src/inboxRun.ts");
  const chrome = "Instagram\n내 스토리\ntaxreturn77_au\n팔로우";
  const out = tidyScreenText(
    [
      `[m0] ${chrome}\n호주에서 돈 아끼기?`,
      `[m1] ${chrome}\n망고\n성수기 : 11월 ~ 1월\n→ 산미 적음`,
      `[m2] ${chrome}\n망고\n성수기 : 11월 ~ 1월\n→ 산미 적음\n꼭지 쪽에서 달콤한 망고향`,
      `[m3] ${chrome}\n납작복숭아\n성수기 : 12월 ~ 2월\n→ 산미 적음`,
      `[m4] ${chrome}\n체리`,
    ].join("\n"),
  );
  assert.equal(out, "호주에서 돈 아끼기?\n망고\n성수기 : 11월 ~ 1월\n→ 산미 적음\n꼭지 쪽에서 달콤한 망고향\n납작복숭아\n성수기 : 12월 ~ 2월\n→ 산미 적음\n체리");
});

test("a carousel whose caption says little asks for the slides, then sorts what they say", async () => {
  const { raw, post } = await seedBbq();
  const asked = [];
  const options = {
    fetcher: async (url, config) => {
      const body = JSON.parse(config.body);
      asked.push(body.text);
      const slides = /망고/.test(body.text);
      return { ok: true, status: 200, json: async () => ({
        screenText: "", candidates: [],
        products: slides ? [{ name: "망고", brand: "", place: "", where: "", note: "성수기 11~1월\n고르는 법: 달콤한 향", imageIds: [] }] : [],
        tips: [{ text: "제철 과일을 사 먹으면 식비를 아껴요", kind: "city", place: "" }],
      }) };
    },
  };
  const h = harness({ tripId: "paris", postId: post.id }, raw, options);
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  assert.match(words(v.tree), /사진 속 글은 아직 못 읽었어요/);
  await act(async () => v.store.attachPostCapture("paris", post.id, { kind: "screen_recording", media: [{ id: "m0", uri: "file:///a.jpg" }], videoDurationMs: 10500 }));
  const at = new Date(Date.now() + 1000).toISOString();
  await act(async () => v.store.applyCaptureExtraction("paris", post.id, { ok: true, at, result: { candidates: [], screenText: "[m0] 망고\n성수기 : 11월 ~ 1월" } }));
  await act(async () => {});
  assert.equal(asked.length, 2);
  assert.match(asked[1], /망고/);
  assert.match(words(v.tree), /살 것 1/);
  assert.match(words(v.tree), /고르는 법: 달콤한 향/);
  await act(async () => tapText(v, "2개 저장"));
  assert.equal(v.inbox.state.shopping[0].note, "성수기 11~1월\n고르는 법: 달콤한 향");
  await act(async () => v.tree.unmount());
});

test("a time is picked with the wheel or a one-tap time, never typed", async () => {
  const h = harness({});
  const { TimeFields, wheelStep } = h.load("src/timeField.tsx");
  assert.equal(wheelStep("21:43"), 1);
  assert.equal(wheelStep("21:45"), 5);
  assert.equal(wheelStep("21:45", 1), 1);
  let values = { a: "09:10", b: "" };
  let tree;
  const element = () =>
    React.createElement(TimeFields, {
      items: [
        { label: "시작", value: values.a, onChange: (v) => (values = { ...values, a: v }), quick: ["08:00"] },
        { label: "끝", value: values.b, onChange: (v) => (values = { ...values, b: v }), quick: ["20:00"], emptyLabel: "자동" },
      ],
    });
  await act(async () => { tree = create(element()); });
  const press = async (label) => {
    await act(async () => tree.root.findAllByType("Pressable").find((n) => n.props.accessibilityLabel === label).props.onPress());
    await act(async () => tree.update(element()));
  };
  const wheels = () => tree.root.findAll((n) => n.type === "TimeWheel");
  assert.equal(tree.root.findAll((n) => n.type === "TextInput").length, 0);
  assert.equal(wheels().length, 0);
  await press("시작 09:10, 바꾸기");
  assert.equal(wheels().length, 1);
  assert.equal(wheels()[0].props.minuteInterval, 5);
  assert.equal(wheels()[0].props.value.getHours(), 9);
  await act(async () => wheels()[0].props.onChange({ type: "set" }, new Date(2026, 0, 15, 7, 5)));
  assert.equal(values.a, "07:05");
  await act(async () => tree.update(element()));
  await press("시작 08:00");
  assert.equal(values.a, "08:00");
  // Opening the other time moves the one wheel there; an empty time takes what the wheel shows.
  await press("끝 자동, 바꾸기");
  assert.equal(wheels().length, 1);
  assert.equal(values.b, "10:00");
  await press("끝 자동");
  assert.equal(values.b, "");
  assert.equal(wheels().length, 0);
  await act(async () => tree.unmount());
});

test("going through posts: the next two are read ahead, not the whole list, and open without another request", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () =>
    base.store.importInstagram(
      "paris",
      Array.from({ length: 6 }, (_, i) => ({ ...bbqPost, id: `a${i}`, url: `https://www.instagram.com/p/Ahead${i}/`, name: `글 ${i}`, caption: `기념품 추천 글 번호${i}`, candidates: [] })),
    ),
  );
  const posts = base.store.trips[0].inspirations;
  const raw = seed.raw;
  await act(async () => base.tree.unmount());
  const asked = [];
  const options = {
    fetcher: async (url, config) => {
      asked.push(JSON.parse(config.body).text.match(/번호(\d)/)[1]);
      return { ok: true, status: 200, json: async () => ({ ...bbqReading, candidates: [] }) };
    },
  };
  const h = harness({ tripId: "paris", postId: posts[0].id, review: "1" }, raw, options);
  const v = await mountScreen(h, inspirationScreen);
  await act(async () => {});
  await act(async () => {});
  assert.deepEqual(asked, ["0", "1", "2"]);
  const { tripPostItem } = h.load("src/inbox.ts");
  assert.ok(tripPostItem(v.inbox.state, "paris", posts[1].id).reading);
  assert.equal(tripPostItem(v.inbox.state, "paris", posts[3].id), undefined);
  // Reading ahead does not mark anything as seen.
  assert.ok(v.store.trips[0].inspirations.every((p) => !p.reviewed));
  await act(async () => v.tree.unmount());
  // Opened from a list (not one by one): only that post.
  asked.length = 0;
  const h2 = harness({ tripId: "paris", postId: posts[4].id }, raw, options);
  const v2 = await mountScreen(h2, inspirationScreen);
  await act(async () => {});
  assert.deepEqual(asked, ["4"]);
  await act(async () => v2.tree.unmount());
});

test("the same post is never asked for twice at once", async () => {
  const waiting = [];
  const h = harness({}, null, { fetcher: () => new Promise((r) => waiting.push(r)) });
  const { readTripPost } = h.load("src/inboxRun.ts");
  const inbox = { openTripPost: () => ({ id: "x" }), applyReading: () => ({ ok: true, message: "" }) };
  const post = { ...bbqPost, candidates: [] };
  const a = readTripPost("paris", post, "", inbox);
  const b = readTripPost("paris", post, "", inbox);
  assert.equal(waiting.length, 1);
  waiting[0]({ ok: true, status: 200, json: async () => bbqReading });
  assert.equal((await a).ok, true);
  assert.equal((await b).ok, true);
});

const booking = { id: "booking-1", name: "오르세 미술관", date: "2026-11-13", time: "14:00", duration: 60, query: "" };
test("a booking saved on its own screen shows on the AI plan screen below and its next save keeps it", async () => {
  const h = harness({ tripId: "paris" }, null, { fetcher: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const trip = () => v.store.trips.find((t) => t.id === "paris");
  // Opening the row saves the conditions; the 예약 screen then saves the booking on top of them.
  await act(async () => tapText(v, "세부 조건"));
  await act(async () => tapText(v, "예약"));
  await act(async () => v.store.savePlanning("paris", { ...trip().planning, fixed: [booking] }));
  assert.ok(v.tree.root.findAll((n) => n.props.accessibilityLabel === "예약 1개 고치기").length);
  await act(async () => tapText(v, "항공편"));
  assert.equal(trip().planning.fixed.length, 1);
  await act(async () => tapText(v, "AI로 일정 만들기"));
  assert.equal(trip().planning.fixed.length, 1);
  await act(async () => v.tree.unmount());
});
test("the booking screen says why it cannot save next to the button, and saves the time picked with the wheel", async () => {
  const h = harness({ tripId: "paris", focus: "fixed" });
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const type = (label, text) =>
    act(async () =>
      v.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === label)[0].props.onChangeText(text));
  await act(async () => tapText(v, "＋ 예약·고정 일정 추가"));
  await act(async () => tapText(v, "저장"));
  const page = words(v.tree);
  const at = page.indexOf("1번째 예약의 이름을 적어 주세요.");
  assert.ok(at > page.indexOf("＋ 예약·고정 일정 추가"));
  assert.equal(h.navigation.length, 0);
  await type("고정 일정 1 이름", "루브르 투어");
  const pressLabel = (label) =>
    act(async () => v.tree.root.findAllByType("Pressable").find((n) => n.props.accessibilityLabel === label).props.onPress());
  await pressLabel("걸리는 시간 2시간");
  await pressLabel("걸리는 시간 늘리기");
  await pressLabel("고정 일정 1 시각 14:00, 바꾸기");
  await act(async () => v.tree.root.findAll((n) => n.type === "TimeWheel")[0].props.onChange({ type: "set" }, new Date(2026, 0, 15, 9, 30)));
  await act(async () => tapText(v, "저장"));
  assert.deepEqual(h.navigation.at(-1), { back: true });
  assert.equal(v.store.trips.find((t) => t.id === "paris").planning.fixed[0].time, "09:30");
  assert.equal(v.store.trips.find((t) => t.id === "paris").planning.fixed[0].duration, 135);
  await act(async () => v.tree.unmount());
});
test("an old stay outside the trip dates does not block saving a booking, only asking for a plan", async () => {
  const h = harness({ tripId: "paris" });
  const { savePlanningPart, conditionsError, defaultConditions, tidyClock } = h.load("src/planner.ts");
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  const trip = v.store.trips.find((t) => t.id === "paris");
  const stay = { id: "s", name: "Hotel", query: "Paris", checkIn: "2020-01-01", checkOut: "2020-01-02", inTime: "15:00", outTime: "11:00" };
  const old = { ...trip, planning: { ...defaultConditions(trip), stays: [stay] } };
  const r = savePlanningPart([old], "paris", "fixed", [booking]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.trips[0].planning.stays.length, 1);
  assert.ok(conditionsError(old, r.trips[0].planning).includes("숙소"));
  assert.equal(savePlanningPart([old], "paris", "fixed", [{ ...booking, date: "2020-01-01" }]).ok, false);
  assert.deepEqual(["9:00", "930", "14시", "14시30분", "9", "25:00"].map(tidyClock), ["09:00", "09:30", "14:00", "14:30", "09:00", "25:00"]);
  await act(async () => v.tree.unmount());
});
async function australia(options = {}) {
  const first = harness({ tripId: "paris" });
  const seeded = await mountScreen(first, "src/app/trip/[tripId]/plan.tsx");
  const base = JSON.parse(JSON.stringify(seeded.store.trips.find((t) => t.id === "paris")));
  const planning = JSON.parse(JSON.stringify(first.load("src/planner.ts").defaultConditions(base)));
  await act(async () => seeded.tree.unmount());
  const place = (id, name, address) => ({
    id, name, address, query: address, category: "식사", area: "", description: "", image: "",
    sourcePostIds: [], matchStatus: "confirmed",
  });
  const importedPlaces = [
    place("mel1", "Dukes Coffee", "247 Flinders Ln, Melbourne VIC 3000"),
    place("mel2", "Good Measure", "193 Lygon St, Carlton VIC 3053"),
    place("syd1", "Mamak", "15 Goulburn St, Haymarket NSW 2000"),
    place("syd2", "Restaurant Hubert", "15 Bligh St, Sydney NSW 2000"),
    place("none", "이름만 저장한 곳", "주소 모름"),
  ];
  const dates = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"];
  const trip = {
    ...base, id: "aus", name: "호주", city: "Melbourne", country: "Australia", start: dates[0], end: dates.at(-1),
    days: dates.map((date, i) => ({ ...base.days[0], id: `d${i}`, date, items: [] })),
    segments: [
      { id: "m", city: "Melbourne", country: "Australia", start: "2026-12-23", end: "2026-12-26" },
      { id: "s", city: "Sydney", country: "Australia", start: "2026-12-26", end: "2026-12-28" },
    ],
    importedPlaces, candidates: importedPlaces.map((p) => p.id), planDraft: undefined,
  };
  trip.planning = {
    ...planning, stays: [], flights: [], fixed: [], mustIds: [], durations: {},
    rangeStart: "2026-12-23", rangeEnd: "2026-12-25",
    selectedIds: importedPlaces.map((p) => p.id), knownPlaceIds: importedPlaces.map((p) => p.id), ...options.planning,
  };
  const h = harness({ tripId: "aus" }, JSON.stringify([trip]), options);
  const v = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  assert.ok(v.store.trips.some((t) => t.id === "aus"), "seeded trip loads");
  return v;
}
const pressA11y = (v, label) =>
  act(async () => v.tree.root.findAllByType("Pressable").find((n) => String(n.props.accessibilityLabel).startsWith(label)).props.onPress());
const boxes = (v) =>
  v.tree.root.findAllByType("Pressable").filter((n) => n.props.accessibilityRole === "checkbox").map((n) => n.props.accessibilityLabel.replace(" 계획에 선택", ""));

test("AI plan: a Melbourne period lists and plans only Melbourne places; Sydney is one tap away", async () => {
  const v = await australia({ fetcher: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  await act(async () => tapText(v, "장소"));
  assert.deepEqual(boxes(v), ["Dukes Coffee", "Good Measure"]);
  // A place whose city is unknown is not lost: it has its own tab.
  await pressA11y(v, "도시 미정 1곳");
  assert.deepEqual(boxes(v), ["이름만 저장한 곳"]);
  await pressA11y(v, "이름만 저장한 곳 계획에");
  // Sydney's ticks from before stay out of a Melbourne plan.
  await act(async () => tapText(v, "AI로 일정 만들기"));
  const saved = () => v.store.trips.find((t) => t.id === "aus").planning;
  assert.deepEqual(JSON.parse(JSON.stringify(saved().selectedIds)), ["mel1", "mel2"]);
  // Sydney tab: shown but not tickable in this period, with a button that plans Sydney instead.
  await pressA11y(v, "Sydney 2곳");
  assert.deepEqual(boxes(v), []);
  assert.ok(words(v.tree).includes("Mamak"));
  await act(async () => tapText(v, "Sydney 12/26–12/28 일정 짜기"));
  assert.deepEqual(boxes(v), ["Mamak", "Restaurant Hubert"]);
  await act(async () => tapText(v, "AI로 일정 만들기"));
  assert.deepEqual(JSON.parse(JSON.stringify(saved().selectedIds)), ["syd1", "syd2"]);
  assert.equal(saved().rangeStart, "2026-12-26");
  await act(async () => v.tree.unmount());
});
test("AI plan: a whole-trip period offers every city by tab, and select-all touches only the city shown", async () => {
  const v = await australia({ planning: { rangeEnd: "2026-12-28" } });
  await act(async () => tapText(v, "장소"));
  assert.deepEqual(boxes(v), ["Dukes Coffee", "Good Measure"]);
  assert.ok(v.tree.root.findAll((n) => n.props.accessibilityLabel === "장소 5곳 고르기").length);
  await act(async () => tapText(v, "모두 해제"));
  assert.ok(v.tree.root.findAll((n) => n.props.accessibilityLabel === "장소 3곳 고르기").length > 0);
  await pressA11y(v, "Sydney 2곳");
  assert.deepEqual(boxes(v), ["Mamak", "Restaurant Hubert"]);
  await act(async () => v.tree.unmount());
});
test("AI plan: moving the period to a city with nothing ticked ticks its places, and keeps the traveler's own picks", () => {
  const h = harness({});
  const { planCities, selectionForCities } = h.load("src/segmentPick.ts");
  const trip = {
    city: "Melbourne", country: "Australia", start: "2026-12-23", end: "2026-12-28", days: [], candidates: [],
    segments: [
      { id: "m", city: "Melbourne", start: "2026-12-23", end: "2026-12-26" },
      { id: "s", city: "Sydney", start: "2026-12-26", end: "2026-12-28" },
    ],
  };
  const places = [{ id: "m1", address: "Melbourne" }, { id: "s1", address: "Sydney" }, { id: "s2", address: "Sydney" }];
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(planCities(trip, { rangeStart: "2026-12-23", rangeEnd: "2026-12-25" })), ["Melbourne"]);
  assert.deepEqual(plain(planCities(trip, {})), ["Melbourne", "Sydney"]);
  assert.deepEqual(plain(planCities(trip, {}, ["s"])), ["Sydney"]);
  assert.deepEqual(plain(selectionForCities(trip, places, ["m1"], ["Melbourne"], ["Sydney"], 250)), ["m1", "s1", "s2"]);
  assert.deepEqual(plain(selectionForCities(trip, places, ["m1", "s2"], ["Melbourne"], ["Sydney"], 250)), ["m1", "s2"]);
});

test("the place screen shows the city its address is in, opens its Google Maps page, and keeps a picked city", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.segments = [
    { id: "s1", city: "Sydney", country: "Australia", start: t.start, end: t.start },
    { id: "s2", city: "Melbourne", country: "Australia", start: t.start, end: t.end },
  ];
  t.city = "Sydney";
  t.importedPlaces = [{ id: "craft", name: "Craft Victoria", category: "관광", area: "Sydney", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed",
    query: "Craft Victoria, Watson Pl, Melbourne VIC 3000", address: "Watson Pl, Melbourne VIC 3000", googlePlaceId: "g-craft" }];
  t.candidates = ["craft"];
  const h = harness({ tripId: t.id, placeId: "craft" }, JSON.stringify(source));
  const view = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  assert.ok(words(view.tree).includes("Melbourne · 일정에 없음"));
  await act(async () => tapText(view, "구글 지도에서 보기"));
  assert.match(h.openedUrls.at(-1), /maps\/search.*query_place_id=g-craft/);
  // Typing an address that names no city: the tapped city is kept, and the old Google id is not.
  await act(async () => openMore(view));
  await act(async () => tapText(view, "주소 수정"));
  await act(async () => tapLabel(view, "Sydney에서 검색"));
  await act(async () => tapText(view, "검색에 없으면 주소 직접 입력"));
  await act(async () =>
    view.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "확인할 지도 검색어").props.onChangeText("1 Unknown Lane"),
  );
  await act(async () => tapText(view, "이 주소로 바꾸기"));
  const saved = view.store.trips[0].importedPlaces[0];
  assert.equal(saved.city, "Sydney");
  assert.equal(saved.googlePlaceId, undefined);
  assert.ok(words(view.tree).includes("Sydney · 일정에 없음"));
  await act(async () => view.tree.unmount());
});

test("가고 싶은 곳 list can be copied or shared as text, only what is shown", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () => base.tree.unmount());
  const stored = JSON.parse(JSON.stringify(base.store.trips));
  const trip = stored.find((t) => t.id === "paris");
  const add = (id, extra) => ({ id, name: id, category: "영감", area: "Paris", description: "", image: "", query: id, sourcePostIds: [], matchStatus: "confirmed", ...extra });
  trip.importedPlaces = [
    add("Alpha Coffee", { address: "1 Rue A, 75001 Paris", note: "창가 자리\n플랫화이트" }),
    add("Beta Museum", { matchStatus: "needs_confirmation" }),
  ];
  trip.candidates = ["Alpha Coffee", "Beta Museum"];
  trip.planning = { ...JSON.parse(JSON.stringify(seed.load("src/planner.ts").defaultConditions(trip))), mustIds: ["Alpha Coffee"] };
  const { listText } = seed.load("src/listExport.ts");
  const text = listText("Paris 2곳", [
    { name: "Alpha Coffee", kind: "카페", address: "1 Rue A", note: "창가\n자리", must: true, times: 3 },
    { name: "Beta", kind: "관광", unconfirmed: true },
    { name: "Gamma", kind: "카페" },
  ]);
  assert.equal(text, "Paris 2곳\n\n[카페 2]\n1. Alpha Coffee | 꼭 가기 | 추천 3번 | 1 Rue A | 메모: 창가 자리\n2. Gamma\n\n[관광 1]\n3. Beta | 주소 미확인");

  const options = {};
  const h = harness({ tripId: "paris" }, JSON.stringify(stored), options);
  const v = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  const press = (label) => v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === label)[0].props.onPress();
  await act(async () => press("보이는 2곳 목록 복사"));
  assert.match(options.copied, /Alpha Coffee \| 꼭 가기 \| 1 Rue A, 75001 Paris \| 메모: 창가 자리 플랫화이트/);
  assert.match(options.copied, /Beta Museum \| 주소 미확인/);
  assert.match(words(v.tree), /2곳을 복사했어요/);
  await act(async () => press("보이는 2곳 목록 공유"));
  assert.equal(options.sharedText, options.copied);
  await act(async () => v.tree.unmount());
});

test("trip home's back leaves the trip; journal steps back to the trip home", async () => {
  for (const [path, label, to] of [["/trip/paris", "여행 목록으로", "/chapters"], ["/trip/paris/journal", "여행 홈으로", "/trip/[tripId]"]]) {
    const h = harness({ tripId: "paris" }, null, { pathname: path });
    const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/_layout.tsx");
    const header = view.tree.root.findByType("Tabs").props.screenOptions.headerLeft();
    assert.equal(header.props.accessibilityLabel, label);
    await act(async () => header.props.onPress());
    const nav = h.navigation.at(-1);
    assert.equal(typeof nav === "string" ? nav : nav.pathname, to);
    await act(async () => view.tree.unmount());
  }
});

test("left-out places show grouped reasons, a tighter replan can be undone, and reasons stay in 가고 싶은 곳", async () => {
  const source = JSON.parse(JSON.stringify(harness({}).load("src/data.ts").trips));
  const t = source[0];
  t.start = "2027-02-01";
  t.end = "2027-02-01";
  t.days = [{ date: t.start, items: [] }];
  t.importedPlaces = Array.from({ length: 24 }, (_, i) => ({
    id: `p${i}`, name: `Gallery ${i}`, query: `${i} Test Road`, category: "관광", area: "Tokyo", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed",
  }));
  t.candidates = t.importedPlaces.map((p) => p.id);
  let fail = false;
  const sent = [];
  const asked = { matrix: [], leg: 0 };
  const fact = (from, to, mode) => ({ from, to, mode, durationSeconds: 300, distanceMeters: 300, retrievedAt: "2026-11-14T00:00:00Z" });
  const h = harness({ tripId: "paris" }, JSON.stringify(source), {
    routeFetcher: async (_, o) => {
      const b = JSON.parse(o.body);
      const answer = (x) => ({ ok: true, json: async () => ({ provider: "Google Maps", retrievedAt: "2026-11-14T00:00:00Z", ...x }) });
      if (b.kind === "locate")
        return answer({ located: Object.fromEntries(b.addresses.map((a) => [a, { lat: 35.6 + parseInt(a) * 0.0005, lng: 139.7 }])) });
      if (b.kind === "leg") return asked.leg++, answer(fact(b.from, b.to, b.mode));
      asked.matrix.push(b.addresses.length);
      return answer({ routes: b.addresses.flatMap((x) => b.addresses.flatMap((y) => b.modes.map((m) => fact(x, y, m)))) });
    },
    fetcher: async (_, o) => {
      if (fail) throw Error("offline");
      sent.push(JSON.parse(o.body));
      return { ok: true, json: async () => ({ suggestions: [] }) };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/plan.tsx");
  await act(async () => tapText(view, "AI로 일정 만들기"));
  const first = view.store.trips[0].planDraft;
  const n = first.rows.length;
  assert.ok(n > 0 && n < 24);
  assert.ok(Math.max(...asked.matrix) <= 10);
  assert.ok(n > 10, "a day is not limited to the ten addresses of one map request");
  assert.ok(asked.leg > 0, "guessed legs are looked up");
  assert.ok(words(view.tree).includes(`후보 24곳 중 ${n}곳을 넣었어요`));
  assert.ok(words(view.tree).includes(`빠진 ${24 - n}곳의 이유`));
  await act(async () => tapText(view, "여행 속도만큼 다 찼어요"));
  assert.ok(words(view.tree).includes("지금 여행 속도는 하루 13곳이에요"));

  await act(async () => tapText(view, "더 촘촘하게 다시 짜기"));
  assert.ok(words(view.tree).includes("20:00 → "));
  await act(async () => tapText(view, "다시 짜기"));
  const now = view.store.trips[0];
  assert.equal(now.planning.pace, "active");
  assert.equal(now.planning.buffer, 15);
  assert.equal(now.planning.end, "21:00");
  assert.ok(now.planDraft.rows.length > n, "tighter plan fits more");
  assert.ok(words(view.tree).includes(`${n}곳에서 ${now.planDraft.rows.length}곳으로 늘었어요`));
  await act(async () => tapText(view, "이전 제안으로 돌아가기"));
  assert.equal(view.store.trips[0].planDraft.id, first.id);
  assert.equal(view.store.trips[0].planning.buffer, 30);

  fail = true;
  await act(async () => tapText(view, "더 촘촘하게 다시 짜기"));
  await act(async () => tapText(view, "다시 짜기"));
  assert.equal(view.store.trips[0].planDraft.id, first.id);
  assert.equal(view.store.trips[0].planning.pace, "balanced");
  assert.ok(words(view.tree).includes("이전 제안을 그대로 두었어요"));

  let applied;
  await act(async () => { applied = view.store.applyDraft("paris", first.rows.map((r) => r.id), true); });
  assert.equal(applied.ok, true, applied.message);
  assert.equal(view.store.trips[0].leftOut.items.length, 24 - n);
  const raw = h.raw;
  await act(async () => view.tree.unmount());

  const tab = harness({ tripId: "paris" }, raw);
  const list = await mountScreen(tab, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  assert.ok(words(list.tree).includes(`AI 일정에서 빠진 곳 ${24 - n}`));
  assert.ok(words(list.tree).includes("빠짐 · 하루 곳 수 다 참"));
  await act(async () => tapText(list, "이유 보기"));
  assert.ok(words(list.tree).includes("여행 속도만큼 다 찼어요"));
  await act(async () => tapText(list, "더 촘촘하게 다시 짜기"));
  assert.equal(tab.navigation.at(-1).params.tighter, "1");
  await act(async () => list.tree.unmount());
});

test("저장한 곳 lists each place once in the 가고 싶은 곳 look, by city and 종류, and a changed 종류 shows at once", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.city = "Sydney";
  t.segments = [
    { id: "s1", city: "Sydney", country: "Australia", start: t.start, end: t.start },
    { id: "s2", city: "Melbourne", country: "Australia", start: t.start, end: t.end },
  ];
  const place = (id, name, query, note) => ({ id, name, note, category: "맛집·카페", area: "", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed", query, address: query });
  t.importedPlaces = [
    place("wong", "mr. wong", "3 Bridge Ln, Sydney NSW 2000", "광동요리 식당"),
    place("mecca", "mecca coffee alexandria", "26 Bourke Rd, Alexandria NSW 2015", "브런치도 갈끔하게 잘함"),
    place("lune", "Lune Croissanterie", "119 Rose St, Fitzroy VIC 3065"),
    place("lune2", "Lune Croissanterie", "Collins St, Melbourne VIC 3000"),
  ];
  t.candidates = t.importedPlaces.map((p) => p.id);
  const h = harness({ trip: t.id }, JSON.stringify(source));
  const v = await mountScreen(h, "src/app/places.tsx");
  const rows = () => v.tree.root.findAll((n) => n.type === "Pressable" && String(n.props.accessibilityLabel).endsWith(" 열기")).map((n) => n.props.accessibilityLabel.replace(" 열기", ""));
  // Same count as the trip's own list, and a café with 브런치 is one row, not two.
  assert.equal(rows().length, t.candidates.length);
  assert.ok(words(v.tree).includes("전체 4"));
  assert.ok(words(v.tree).includes("카페, 식사 · Sydney"));
  assert.equal(words(v.tree).includes("목차"), false);
  assert.equal(words(v.tree).includes(t.name), false);
  await act(async () => tapText(v, "식사 2"));
  assert.deepEqual(rows(), ["mr. wong", "mecca coffee alexandria"]);
  // A 종류 with nothing in the next city falls back to everything there.
  await act(async () => tapText(v, "Melbourne 2"));
  assert.equal(rows().length, 2);
  await act(async () => tapText(v, "전체 4"));
  await act(async () => tapText(v, "mr. wong"));
  assert.deepEqual({ ...h.navigation.at(-1).params }, { tripId: t.id, placeId: "wong" });
  // 종류 changed from another screen: one shared copy, so the list follows.
  const { usePlaceBookOverrides } = h.load("src/placeBookStore.ts");
  let other;
  const Probe = () => { other = usePlaceBookOverrides(); return null; };
  let probe;
  await act(async () => { probe = create(React.createElement(Probe)); });
  await act(async () => other.pick("mr. wong", ["bar"]));
  assert.ok(words(v.tree).includes("바·펍 1"));
  await act(async () => { probe.unmount(); v.tree.unmount(); });
});

test("the place screen changes a saved place's 종류", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.importedPlaces = [{ id: "ind", name: "Industry Beans", category: "카페", area: "", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed", query: "Paris", address: "Paris" }];
  t.candidates = ["ind"];
  const v = await mountScreen(harness({ tripId: t.id, placeId: "ind" }, JSON.stringify(source)), "src/app/trip/[tripId]/place/[placeId].tsx");
  // The row shows the 종류 in use; the choices open from it.
  assert.equal(words(v.tree).includes("카페 ✓"), false);
  await act(async () => tapLabel(v, "종류 바꾸기"));
  assert.ok(words(v.tree).includes("카페 ✓"));
  await act(async () => tapText(v, "카페 ✓"));
  assert.ok(words(v.tree).includes("하나 이상"));
  await act(async () => tapText(v, "식사"));
  assert.ok(words(v.tree).includes("식사 ✓"));
  await act(async () => tapText(v, "자동 분류로 되돌리기"));
  assert.equal(words(v.tree).includes("식사 ✓"), false);
  await act(async () => v.tree.unmount());
});
test("못 가게 됐어요 changes the day only after 이대로 바꾸기, shows what changes, and can be undone", async () => {
  const place = (id, name) => ({
    id, name, query: `${name}, Paris`, address: `${name}, Paris`, area: "Paris", category: "관광", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed",
  });
  const stop = (id, name, time) => ({ id: "e-" + id, name, time, placeId: id, location: { label: name, query: `${name}, Paris`, description: "", placeId: id } });
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-14", end: "2026-11-14", candidates: ["c"], inspirations: [],
    importedPlaces: [place("a", "Garden A"), place("b", "Museum B"), place("c", "Museum C")],
    days: [{ date: "2026-11-14", items: [stop("a", "Garden A", "10:00"), stop("b", "Museum B", "15:00")] }],
  };
  const h = harness({ tripId: "paris", date: "2026-11-14" }, JSON.stringify([trip]), {
    fetcher: async (_url, config) => {
      const body = JSON.parse(config.body);
      const lng = { "Garden A, Paris": 2.35, "Museum B, Paris": 2.37, "Museum C, Paris": 2.355 };
      const data = body.kind === "locate"
        ? { located: Object.fromEntries(body.addresses.map((q) => [q, { lat: 48.85, lng: lng[q] }])) }
        : { from: body.from, to: body.to, mode: body.mode, durationSeconds: body.to.includes("Museum C") ? 300 : 1200, distanceMeters: 900, retrievedAt: "2026-11-14T00:00:00Z" };
      return { ok: true, json: async () => data };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const names = () => view.store.trips[0].days[0].items.map((e) => e.name);
  const pause = (ms) => act(async () => new Promise((r) => setTimeout(r, ms)));
  // The card itself says nothing about a problem: the choices sit behind ···.
  assert.equal(words(view.tree).includes("못 가게"), false);
  const manage = async (title) => {
    await act(async () => tapLabel(view, "Garden A 일정 관리"));
    await act(async () => tapText(view, title));
    await pause(450);
  };
  await manage("이번 여행에서 제외");
  assert.deepEqual([...names()], ["Museum B"]);
  assert.equal(view.store.trips[0].candidates.includes("a"), false);
  assert.equal(view.store.trips[0].importedPlaces.some((p) => p.id === "a"), false);
  await act(async () => tapText(view, "되돌리기"));
  assert.deepEqual([...names()], ["Garden A", "Museum B"]);
  assert.ok(view.store.trips[0].importedPlaces.some((p) => p.id === "a"));
  await manage("일정에서 빼고 가고 싶은 곳에 남기기");
  assert.ok(view.store.trips[0].candidates.includes("a"));
  await act(async () => tapText(view, "되돌리기"));
  await manage("근처 다른 곳으로 바꾸기");
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 2)));
  const shown = words(view.tree);
  for (const text of ["대신 Museum C 가기", "빠짐", "Garden A · 가고 싶은 곳에 남겨 둬요", "추가", "Museum C · 아침", "지금 여는지 지도에서 한 번 더"])
    assert.ok(shown.includes(text), text);
  assert.deepEqual([...names()], ["Garden A", "Museum B"]);
  await act(async () => tapText(view, "이대로 바꾸기"));
  assert.deepEqual([...names()], ["Museum C", "Museum B"]);
  assert.ok(view.store.trips[0].candidates.includes("a"));
  await act(async () => view.store.undoManualEdit("paris"));
  assert.deepEqual([...names()], ["Garden A", "Museum B"]);
  await act(async () => view.tree.unmount());
});

test("place screen: photo or 종류 icon on top, small map once located, 일정에 넣기 fixed at the bottom", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  const place = { id: "ind", name: "Industry Beans", category: "카페", area: "", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed", query: "3 Rose St, Paris", address: "3 Rose St, Paris" };
  t.importedPlaces = [place];
  t.candidates = ["ind"];
  const file = "src/app/trip/[tripId]/place/[placeId].tsx";
  const count = (v, type) => v.tree.root.findAll((n) => n.type === type).length;
  let lookups = 0;
  const routeFetcher = async (_url, config) => {
    const body = JSON.parse(config.body);
    assert.equal(body.kind, "locate");
    lookups++;
    return { ok: true, json: async () => ({ located: { "3 Rose St, Paris": { lat: 48.85, lng: 2.35 } } }) };
  };
  const h = harness({ tripId: t.id, placeId: "ind" }, JSON.stringify(source), { routeFetcher });
  const v = await mountScreen(h, file);
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  assert.equal(count(v, "Image"), 0);
  assert.equal(count(v, "MapView"), 1);
  assert.equal(lookups, 1);
  // No answer about hours: says so, never made up, and Google Maps is one tap away.
  assert.ok(words(v.tree).includes("지금은 불러오지 못했어요"));
  await act(async () => tapText(v, "구글 지도에서 보기"));
  assert.match(h.openedUrls.at(-1), /google.com\/maps\/search/);
  const footer = v.tree.root.findAll((n) => typeof n.type === "function" && n.type.name === "Page")[0].props.footer;
  assert.ok(footer);
  await act(async () => tapText(v, "일정에 넣기"));
  assert.ok(words(v.tree).includes("언제 방문할까요?"));
  await act(async () => v.tree.unmount());
  // Opened again: the position is remembered, nothing is asked again.
  const again = await mountScreen(h, file);
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  assert.equal(count(again, "MapView"), 1);
  assert.equal(lookups, 1);
  await act(async () => again.tree.unmount());

  // A photo that fails to load gives way to the icon; without a position there is no map.
  place.image = "https://example.com/a.jpg";
  const w = await mountScreen(harness({ tripId: t.id, placeId: "ind" }, JSON.stringify(source), { routeFetcher: async () => ({ ok: true, json: async () => ({ located: {} }) }) }), file);
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  assert.equal(count(w, "MapView"), 0);
  const image = w.tree.root.findAll((n) => n.type === "Image")[0];
  await act(async () => image.props.onError());
  assert.equal(count(w, "Image"), 0);
  await act(async () => w.tree.unmount());
});

test("the schedule shows each stop's hours that day and warns when it is closed", async () => {
  const place = (id, name) => ({ id, name, query: `${name}, Paris`, address: `${name}, Paris`, area: "Paris", category: "관광", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed" });
  const stop = (id, name, time, more) => ({ id: "e-" + id, name, time, placeId: id, location: { label: name, query: `${name}, Paris`, description: "", placeId: id }, ...more });
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-14", end: "2026-11-14", candidates: [], inspirations: [],
    importedPlaces: [place("a", "Garden A"), place("b", "Museum B"), place("c", "Done C")],
    days: [{ date: "2026-11-14", items: [stop("c", "Done C", "09:00", { visitedOn: "2026-11-14" }), stop("a", "Garden A", "10:00"), stop("b", "Museum B", "15:00")] }],
  };
  const asked = [];
  const h = harness({ tripId: "paris", date: "2026-11-14" }, JSON.stringify([trip]), {
    fetcher: async (url, config) => {
      if (!String(url).endsWith("/hours")) throw Error("offline");
      const { places } = JSON.parse(config.body);
      asked.push(...places.map((p) => p.query));
      const week = { "Garden A": [[6, 540, 1020]], "Museum B": [[1, 540, 1020]] };
      return { ok: true, json: async () => ({ hours: places.map((p) => ({ status: "ok", googlePlaceId: "x", name: "", business: "OPERATIONAL", offset: 60, week: week[p.query.split(",")[0]] })) }) };
    },
  });
  const v = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await act(async () => new Promise((r) => setTimeout(r, 700)));
  // Folded by default: the red warning still shows, ordinary hours wait behind the triangle.
  assert.ok(words(v.tree).includes("이날은 쉬는 날이에요"));
  assert.equal(words(v.tree).includes("영업 09:00–17:00"), false);
  assert.equal(
    v.tree.root.findAll((n) => n.type === "Pressable" && n.props.accessibilityLabel === "Garden A 현재 위치에서 경로 찾기").length,
    0,
  );
  await unfold(v);
  assert.deepEqual(asked, ["Garden A, Garden A, Paris", "Museum B, Museum B, Paris"]);
  const shown = words(v.tree);
  assert.ok(shown.includes("영업 09:00–17:00"));
  assert.ok(shown.includes("이날은 쉬는 날이에요"));
  assert.ok(shown.includes("영업시간 Google Maps"));
  await act(async () => v.tree.unmount());
});

test("a stop without a saved place opens the place screen, not the change screen; same-named saved place and posts are found", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.city = "Sydney"; t.country = "Australia";
  t.segments = [
    { id: "s1", city: "Sydney", country: "Australia", start: t.start, end: t.days[1].date },
    { id: "s2", city: "Melbourne", country: "Australia", start: t.days[1].date, end: t.end },
  ];
  const date = t.days[2].date;
  const stop = (id, name, query, extra = {}) => ({ id, time: "14:00", name, ...(query ? { location: { label: name, query, description: "" } } : {}), ...extra });
  const saved = (id, name, address, extra = {}) => ({ id, name, category: "", area: "Sydney", description: "", image: "", sourcePostIds: ["p1"], matchStatus: "confirmed", query: address, address, ...extra });
  t.importedPlaces = [saved("craft", "Craft Victoria", "Watson Pl, Melbourne VIC 3000"), saved("pool", "North Sydney Olympic Pool", "4 Alfred St, Milsons Point NSW 2061"), saved("syd", "Chain Shop", "1 George St, Sydney NSW 2000")];
  t.candidates = ["craft", "pool", "syd"];
  const post = (id, name, caption, candidates = []) => ({ id, name, url: `https://www.instagram.com/p/${id}/`, caption, owner: "", username: "", collection: "", category: "", candidates });
  t.inspirations = [post("p1", "공예", "Craft Victoria"), post("p2", "멜번 쇼핑", "Melbourne Central 안에 있는 가게")];
  t.days[2].items = [
    stop("mc", "Melbourne Central", "Melbourne Central, 211 La Trobe St, Melbourne VIC 3000", { note: "시계탑 보기" }),
    stop("cv", "craft victoria", "Watson Pl, Melbourne VIC 3000"),
    stop("ch", "Chain Shop", "9 Swanston St, Melbourne VIC 3000"),
    stop("free", "산책"),
  ];
  const raw = JSON.stringify(source);
  const e = seed.load("src/entryPlace.ts");
  assert.equal(e.placeIdOfEntry(t, date, t.days[2].items[0]), "entry:mc");
  assert.equal(e.placeIdOfEntry(t, date, t.days[2].items[1]), "craft");
  assert.equal(e.placeIdOfEntry(t, date, t.days[2].items[2]), "entry:ch"); // the Sydney shop is another one
  assert.equal(e.placeIdOfEntry(t, date, t.days[2].items[3]), undefined);
  assert.equal(e.entryPlace(t, "entry:mc").address, "211 La Trobe St, Melbourne VIC 3000");
  assert.equal(e.entryPosts(t, "entry:ch").posts.length, 0); // nor its post

  const list = harness({ tripId: t.id, date }, raw);
  const day = await mountScreen(list, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await unfold(day);
  await act(async () => tapLabel(day, "Melbourne Central 장소 상세"));
  const to = list.navigation.at(-1);
  assert.equal(to.pathname, "/trip/[tripId]/place/[placeId]");
  assert.equal(to.params.placeId, "entry:mc");
  await act(async () => tapLabel(day, "Melbourne Central 연결 장소 변경"));
  assert.equal(list.navigation.at(-1).pathname, "/trip/[tripId]/entry/[entryId]");
  await act(async () => tapLabel(day, "산책 장소 지정"));
  assert.equal(list.navigation.at(-1).pathname, "/trip/[tripId]/entry/[entryId]");
  await act(async () => day.tree.unmount());

  const h = harness({ ...to.params }, raw);
  const v = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  for (const w of ["Melbourne Central", "영업시간", "211 La Trobe St", "시계탑 보기", "이 이름이 나온 게시물", "멜번 쇼핑", "길찾기", "완료"]) assert.ok(words(v.tree).includes(w), w);
  await act(async () => tapText(v, "Instagram"));
  assert.match(h.openedUrls.at(-1), /instagram\.com\/p\/p2/);
  await act(async () => tapText(v, "메모 수정"));
  await act(async () => v.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "장소 메모").props.onChangeText("쇼핑 먼저"));
  await act(async () => tapText(v, "메모 저장"));
  assert.equal(v.store.trips[0].days[2].items[0].note, "쇼핑 먼저");
  await act(async () => tapText(v, "완료"));
  assert.equal(v.store.trips[0].days[2].items[0].visitedOn, date);
  await act(async () => v.tree.unmount());

  // The change screen starts in the stop's own city; the other cities' places wait behind a link.
  const edit = await mountScreen(harness({ tripId: t.id, date, entryId: "mc" }, raw), "src/app/trip/[tripId]/entry/[entryId].tsx");
  assert.ok(words(edit.tree).includes("Craft Victoria"));
  assert.equal(words(edit.tree).includes("North Sydney Olympic Pool"), false);
  await act(async () => tapText(edit, "다른 도시 장소 2곳도 보기"));
  assert.ok(words(edit.tree).includes("North Sydney Olympic Pool"));
  await act(async () => edit.tree.unmount());
});

test("the + sheet: a saved place typed in the other language is found at once, without Google", async () => {
  let calls = 0;
  const h = harness({ tripId: "paris", date: "2026-11-12" }, null, { fetcher: async () => { calls++; throw Error("no"); } });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await act(async () => view.store.addManualPlace("paris", "로열 보태닉 가든스", "1 Rue Test, Paris", "관광"));
  const pid = view.store.trips[0].importedPlaces.find((p) => p.name === "로열 보태닉 가든스").id;
  await act(async () => tapLabel(view, "이 날 일정에 장소 바로 추가"));
  const box = () => view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "장소 검색어")[0];
  await act(async () => box().props.onChangeText("royal bot"));
  assert.ok(view.tree.root.findAll((n) => n.props?.accessibilityLabel === "저장한 곳 선택: 로열 보태닉 가든스").length);
  assert.equal(calls, 0);
  // Picking it looks up where it is and its hours, for the suggestion only: adding works without them.
  await act(async () => tapLabel(view, "저장한 곳 선택: 로열 보태닉 가든스"));
  await act(async () => tapText(view, "로열 보태닉 가든스 추가"));
  assert.equal(view.store.trips[0].days[0].items.filter((e) => e.placeId === pid).length, 1);
  await act(async () => view.tree.unmount());
});

test("the + sheet: the hotel already on this day can be added again, and stays there after a restart", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" }, null, { fetcher: async () => { throw Error("no"); } });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await act(async () => view.store.addManualPlace("paris", "더 풀러튼 호텔", "1 Rue Test, Paris", "숙소"));
  const pid = view.store.trips[0].importedPlaces.find((p) => p.name === "더 풀러튼 호텔").id;
  await act(async () => assert.equal(view.store.place("paris", pid, "더 풀러튼 호텔", "2026-11-12", "08:10").ok, true));
  const before = view.store.trips[0].days[0].items.map((e) => e.id);
  await act(async () => tapLabel(view, "이 날 일정에 장소 바로 추가"));
  const box = view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "장소 검색어")[0];
  await act(async () => box.props.onChangeText("풀러튼"));
  await act(async () => tapLabel(view, "저장한 곳 선택: 더 풀러튼 호텔"));
  assert.ok(words(view.tree).includes("이날 일정에 있어요. 한 번 더 넣을 수 있어요."));
  await act(async () => tapText(view, "더 풀러튼 호텔 추가"));
  const items = view.store.trips[0].days[0].items;
  assert.equal(items.filter((e) => e.placeId === pid).length, 2);
  assert.deepEqual([...items.map((e) => e.id).filter((id) => before.includes(id))], [...before]);
  await act(async () => view.tree.unmount());
  const later = await mountScreen(harness({ tripId: "paris", date: "2026-11-12" }, h.raw), "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  assert.equal(later.store.trips[0].days[0].items.filter((e) => e.placeId === pid).length, 2);
  await act(async () => later.tree.unmount());
});

test("the + sheet: a saved place without an address gets the Google one and is added", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" }, null, {
    fetcher: async () => ({
      ok: true,
      json: async () => ({ results: [{ clientIndex: 0, candidates: [{ displayName: "Cafe Lune", formattedAddress: "9 Rue Test, Paris", placeId: "g9" }] }] }),
    }),
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await act(async () =>
    view.store.importInstagram("paris", [
      { id: "lune", url: "https://instagram.com/p/Lune/", name: "카페", caption: "", owner: "", username: "", collection: "T", category: "카페",
        candidates: [{ id: "c", name: "카페 룬", kind: "manual", confidence: "medium" }] },
    ]),
  );
  const postId = view.store.trips[0].inspirations.at(-1).id;
  await act(async () => view.store.confirmInstagram("paris", [{ postId, candidateId: "c" }]));
  const pid = view.store.trips[0].importedPlaces.at(-1).id;
  await act(async () => tapLabel(view, "이 날 일정에 장소 바로 추가"));
  const box = view.tree.root.findAll((n) => n.type === "TextInput" && n.props.accessibilityLabel === "장소 검색어")[0];
  await act(async () => box.props.onChangeText("카페 룬"));
  await act(async () => tapLabel(view, "저장한 곳 선택: 카페 룬"));
  await act(async () => tapLabel(view, "구글 장소 선택: Cafe Lune"));
  await act(async () => tapText(view, "Cafe Lune 추가"));
  const t = view.store.trips[0];
  assert.equal(t.importedPlaces.find((p) => p.id === pid).matchStatus, "confirmed");
  assert.equal(t.importedPlaces.find((p) => p.id === pid).googlePlaceId, "g9");
  assert.equal(t.days[0].items.filter((e) => e.placeId === pid).length, 1);
  await act(async () => view.tree.unmount());
});

test("a scheduled place can be added to several other days at once, and every day is shown", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () => base.store.addManualPlace("paris", "로열 가든", "1 Rue Test, Paris", "관광"));
  const pid = base.store.trips[0].importedPlaces.find((p) => p.name === "로열 가든").id;
  await act(async () => assert.equal(base.store.place("paris", pid, "로열 가든", "2026-11-13", "20:10").ok, true));
  await act(async () => base.tree.unmount());

  const ph = harness({ tripId: "paris", placeId: pid }, seed.raw);
  const view = await mountScreen(ph, "src/app/trip/[tripId]/place/[placeId].tsx");
  await act(async () => tapText(view, "＋ 한 번 더 가기"));
  await act(async () => tapLabel(view, "11월 14일 (토)에 추가"));
  await act(async () => tapLabel(view, "11월 16일 (월)에 추가"));
  await act(async () => tapText(view, "2일에 추가"));
  const on = view.store.trips[0].days.filter((d) => d.items.some((e) => e.placeId === pid)).map((d) => d.date);
  assert.deepEqual([...on], ["2026-11-13", "2026-11-14", "2026-11-16"]);
  assert.ok(words(view.tree).includes("11월 14일 (토), 16일 (월)에도 추가했어요."));
  await act(async () => view.tree.unmount());

  const list = await mountScreen(harness({ tripId: "paris" }, ph.raw), "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  assert.ok(words(list.tree).includes("일정에 있음 · 11월 13일 (금), 14일 (토), 16일 (월)"));
  await act(async () => list.tree.unmount());
});

test("날짜 변경 on the place screen moves that visit in one step and goes back to its new day", async () => {
  const seed = harness({ tripId: "paris" });
  const base = await mountScreen(seed, "src/app/trip/[tripId]/(tabs)/candidates.tsx");
  await act(async () => base.store.addManualPlace("paris", "로열 가든", "1 Rue Test, Paris", "관광"));
  const pid = base.store.trips[0].importedPlaces.find((p) => p.name === "로열 가든").id;
  await act(async () => assert.equal(base.store.place("paris", pid, "로열 가든", "2026-11-13", "09:10").ok, true));
  const before = JSON.stringify(base.store.trips[0].days);
  const id = base.store.trips[0].days.flatMap((d) => d.items).find((e) => e.placeId === pid).id;
  await act(async () => base.tree.unmount());

  const h = harness({ tripId: "paris", placeId: pid, date: "2026-11-13" }, seed.raw);
  const view = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  await act(async () => tapLabel(view, "11월 13일 (금) 오전, 날짜 변경"));
  assert.ok(words(view.tree).includes("옮길 날을 골라 주세요"));
  await act(async () => tapLabel(view, "11월 14일 (토)"));
  await act(async () => tapLabel(view, "오후"));
  await act(async () => tapText(view, "11월 14일 (토) 오후로 옮기기"));
  const on = view.store.trips[0].days.filter((d) => d.items.some((e) => e.id === id));
  assert.deepEqual([...on.map((d) => d.date)], ["2026-11-14"]);
  const time = on[0].items.find((e) => e.id === id).time;
  assert.equal(on[0].items.filter((e) => e.time === time).length, 1);
  const nav = h.navigation.at(-1);
  assert.equal(nav.pathname, "/trip/[tripId]/itinerary");
  assert.equal(nav.params.date, "2026-11-14");
  assert.equal(nav.params.movedNote, "11월 13일 (금) 오전에서 14일 (토) 오후로 옮겼어요.");
  await act(async () => assert.equal(view.store.undoManualEdit("paris").ok, true));
  assert.equal(JSON.stringify(view.store.trips[0].days), before);
  await act(async () => view.tree.unmount());

  const list = await mountScreen(harness(nav.params, h.raw), "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  assert.ok(words(list.tree).includes(nav.params.movedNote));
  await act(async () => list.tree.unmount());
});

test("moving a stop keeps its identity, drops a stale visit mark and never doubles a start time", async () => {
  const h = harness({ tripId: "paris" });
  const v = await mount(h);
  const { moveStop } = h.load("src/moveDay.ts");
  const stop = (id, time, extra = {}) => ({ id, time, name: id, note: "", ...extra });
  const days = [
    { date: "2027-01-01", items: [stop("a", "09:00", { placeId: "p", visitedOn: "2027-01-01", part: "아침", must: true }), stop("b", "10:00", { placeId: "q" })] },
    { date: "2027-01-02", items: [stop("c", "15:00", { placeId: "q" }), stop("d", "16:00")] },
  ];
  const t = { ...v.store.trips[0], start: "2027-01-01", end: "2027-01-02", planning: undefined, days };
  const r = moveStop(t, "a", "2027-01-02", "오후");
  const a = r.days[1].items.find((e) => e.id === "a");
  assert.equal(a.visitedOn, undefined);
  assert.equal(a.part, undefined);
  assert.equal(a.must, true);
  assert.equal(new Set(r.days[1].items.map((e) => e.time)).size, 3);
  assert.equal(r.days[0].items.length, 1);
  // What the schedule shows afterwards is what was picked, for every choice and also on a full day.
  const { shownWhen, mealTaken } = h.load("src/moveDay.ts");
  const busy = { ...t, days: [days[0], { date: "2027-01-02", items: ["09:00", "10:30", "12:30", "15:00", "18:30", "20:30"].map((time, i) => stop("x" + i, time)) }] };
  for (const when of ["아침", "오전", "점심", "오후", "저녁", "밤"]) {
    const out = moveStop(busy, "a", "2027-01-02", when);
    const now = { ...busy, days: out.days };
    assert.equal(shownWhen(now, "2027-01-02", out.days[1].items.find((e) => e.id === "a")), when);
    assert.ok(out.message.includes(`2일 (토) ${when}`), out.message);
    assert.equal(new Set(out.days[1].items.map((e) => e.time)).size, 7);
    if (when === "저녁") assert.equal(mealTaken(now, "c", "2027-01-02", "저녁").id, "a");
  }
  // The day already has this place: it is simply visited twice there.
  assert.equal(moveStop(t, "b", "2027-01-02", "아침").days[1].items.filter((e) => e.placeId === "q").length, 2);
  assert.equal(moveStop(t, "gone", "2027-01-02", "아침"), undefined);
  await act(async () => v.tree.unmount());
});

test("home: 건너뛰기 takes today's stop off without marking it done, and 되돌리기 puts it back", async () => {
  const items = [
    { id: "yoga", name: "호텔 헬스장 요가", time: "08:00" },
    { id: "a", name: "Garden A", time: "10:00", placeId: "a", location: { label: "Garden A", query: "Garden A, Paris", description: "", placeId: "a" } },
    { id: "b", name: "Museum B", time: "15:00" },
  ];
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-14", end: "2026-11-14", candidates: [], inspirations: [],
    importedPlaces: [{ id: "a", name: "Garden A", query: "Garden A, Paris", address: "Garden A, Paris", area: "Paris", category: "관광", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed" }],
    days: [{ date: "2026-11-14", items }],
  };
  const h = harness({ tripId: "paris" }, JSON.stringify([trip]));
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/index.tsx");
  const ids = () => [...view.store.trips[0].days[0].items.map((e) => e.id)];
  await act(async () => tapLabel(view, "호텔 헬스장 요가 건너뛰기"));
  assert.deepEqual(ids(), ["a", "b"]);
  assert.ok(view.store.trips[0].days[0].items.every((e) => !e.visitedOn));
  assert.deepEqual([...view.store.trips[0].candidates], []);
  // A double tap lands on the next stop's button: it must stay.
  await act(async () => tapLabel(view, "Garden A 건너뛰기"));
  assert.deepEqual(ids(), ["a", "b"]);
  await act(async () => tapLabel(view, "호텔 헬스장 요가 건너뛰기 되돌리기"));
  assert.deepEqual(ids(), ["yoga", "a", "b"]);
  assert.ok(!words(view.tree).includes("되돌리기"));
  await act(async () => new Promise((r) => setTimeout(r, 750)));
  await act(async () => tapLabel(view, "호텔 헬스장 요가 건너뛰기"));
  assert.ok(words(view.tree).includes("못 간 곳으로 남겼어요"));
  // Finishing the next stop keeps the record, and the undo touches nothing else.
  await act(async () => tapLabel(view, "Garden A 완료"));
  assert.deepEqual([...view.store.trips[0].skipped.map((x) => x.entry.id)], ["yoga"]);
  await act(async () => tapLabel(view, "호텔 헬스장 요가 건너뛰기 되돌리기"));
  assert.deepEqual(ids(), ["yoga", "a", "b"]);
  assert.ok(view.store.trips[0].days[0].items[1].visitedOn);
  await act(async () => view.tree.unmount());
});
test("the schedule asks one photo for the next stop only, and leaving the hotel is one line that opens", async () => {
  const place = (id, name) => ({
    id, name, query: `${name}, Paris`, address: `${name}, Paris`, area: "Paris", category: "관광", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed",
  });
  const stop = (id, name, time) => ({ id: "e-" + id, name, time, placeId: id, location: { label: name, query: `${name}, Paris`, description: "", placeId: id } });
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-13", end: "2026-11-15", candidates: [], inspirations: [],
    planning: {
      rangeStart: "2026-11-13", rangeEnd: "2026-11-15", pace: "balanced", mode: "mixed", modes: ["walking"], knownPlaceIds: [], start: "09:00", end: "20:00",
      lunch: "12:30", dinner: "18:30", rest: "16:30", buffer: 30, selectedIds: [], mustIds: [], durations: {}, flights: [], fixed: [], notes: "",
      stays: [{ id: "s1", name: "Lane Hotel", query: "Lane Hotel, Paris", checkIn: "2026-11-13", checkOut: "2026-11-15", inTime: "15:00", outTime: "11:00" }],
    },
    importedPlaces: [place("a", "Garden A"), place("b", "Museum B"), place("c", "Museum C")],
    days: [{ date: "2026-11-14", items: [stop("a", "Garden A", "10:00"), stop("b", "Museum B", "15:00"), stop("c", "Museum C", "17:00")] }],
  };
  const photos = [];
  const h = harness({ tripId: "paris", date: "2026-11-14" }, JSON.stringify([trip]), {
    fetcher: async (url, config) => {
      const body = JSON.parse(config.body);
      if (String(url).endsWith("/photos")) {
        photos.push([body.size, ...body.places.map((p) => p.query)]);
        return { ok: true, json: async () => ({ photos: body.places.map(() => ({ status: "ok", googlePlaceId: "g", uri: "https://photo.test/1.jpg", credits: [{ name: "Jane", uri: "" }] })) }) };
      }
      return { ok: true, json: async () => ({ from: body.from, to: body.to, mode: body.mode, durationSeconds: 420, distanceMeters: 434, retrievedAt: "2026-11-14T00:00:00Z" }) };
    },
  });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  await act(async () => new Promise((r) => setTimeout(r, 30)));
  assert.deepEqual(photos, [["large", "Garden A, Garden A, Paris"]]);
  assert.ok(words(view.tree).includes("Lane Hotel에서 출발"));
  assert.equal(words(view.tree).includes("첫 이동"), false);
  await act(async () => tapLabel(view, "Lane Hotel에서 출발, 자세히 보기"));
  assert.ok(words(view.tree).includes("첫 이동"));
  // Rows redraw only when their own facts change: a visit must still show in the row.
  const ticked = () => view.tree.root.findAll((n) => n.props.accessibilityLabel === "Garden A 방문 완료" && n.props.accessibilityState)[0].props.accessibilityState.checked;
  assert.equal(ticked(), false);
  await act(async () => tapLabel(view, "Garden A 완료"));
  await act(async () => new Promise((r) => setTimeout(r, 30)));
  assert.equal(ticked(), true);
  assert.deepEqual(photos.map((p) => p[1]), ["Garden A, Garden A, Paris", "Museum B, Museum B, Paris"]);
  await act(async () => view.tree.unmount());
});

test("a drag whose finger lift is lost never leaves the schedule stuck: a new touch ends it without moving anything", async () => {
  const h = harness({ tripId: "paris", date: "2026-11-12" });
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const before = view.store.trips[0].days[0].items.map((e) => e.id).join();
  const row = view.tree.root.findAll((n) => typeof n.props.onTouchStart === "function" && typeof n.props.onTouchEnd === "function")[0];
  assert.ok(row, "schedule rows listen for a hold");
  const chevrons = () =>
    view.tree.root.findAll((n) => n.type === "Pressable" && / (자세히 보기|접기)$/.test(n.props.accessibilityLabel || "") && !/다음/.test(n.props.accessibilityLabel))
      .filter((n) => ![n.props.style].flat(3).some((st) => st && st.display === "none")).length;
  const shown = chevrons();
  assert.ok(shown > 0);
  await act(async () => {
    row.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 300, touches: [{ pageX: 100, pageY: 300 }] } });
    await new Promise((r) => setTimeout(r, 450));
  });
  assert.equal(chevrons(), 0, "while dragging every row is just its title");
  // The lift never arrives. Later the traveler taps somewhere else.
  const screen = view.tree.root.findAll((n) => n.props.onTouchStart && n !== row && n.props.style && n.props.style.flex === 1)[0];
  await act(async () => {
    await new Promise((r) => setTimeout(r, 200));
    screen.props.onTouchStart({ nativeEvent: {} });
  });
  assert.equal(chevrons(), shown, "rows open back up");
  assert.equal(view.store.trips[0].days[0].items.map((e) => e.id).join(), before, "nothing moved");
  await act(async () => view.tree.unmount());
});

test("schedule: 건너뛰기 on the next card keeps the stop on the day as 못 간 곳, with 되돌리기 and its own menu", async () => {
  const items = [
    { id: "sauna", name: "사우나와 샤워", time: "08:00", tag: "stay" },
    { id: "a", name: "Garden A", time: "10:00" },
    { id: "b", name: "Museum B", time: "15:00", anchorKey: "fixed-b" },
  ];
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-14", end: "2026-11-14", candidates: [], inspirations: [], importedPlaces: [],
    days: [{ date: "2026-11-14", items }],
  };
  const h = harness({ tripId: "paris", date: "2026-11-14" }, JSON.stringify([trip]));
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const ids = () => [...view.store.trips[0].days[0].items.map((e) => e.id)];
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 750)));
  await act(async () => tapLabel(view, "사우나와 샤워 건너뛰기"));
  assert.deepEqual(ids(), ["a", "b"]);
  assert.deepEqual([...view.store.trips[0].candidates], []);
  await act(async () => tapLabel(view, "Garden A 건너뛰기"));
  assert.deepEqual(ids(), ["a", "b"]);
  await act(async () => tapText(view, "되돌리기"));
  assert.deepEqual(ids(), ["sauna", "a", "b"]);
  assert.ok(view.store.trips[0].days[0].items.every((e) => !e.visitedOn));
  for (const name of ["사우나와 샤워", "Garden A"]) {
    await settle();
    await act(async () => tapLabel(view, `${name} 건너뛰기`));
  }
  assert.deepEqual(ids(), ["b"]);
  await settle();
  await act(async () => tapLabel(view, "Museum B 건너뛰기"));
  assert.deepEqual(ids(), []);
  assert.ok(words(view.tree).includes("예약 취소는 직접 해 주세요"));
  assert.ok(words(view.tree).includes("못 간 곳 3"));
  assert.ok(!words(view.tree).includes("아직 정해둔 일정이 없어요"));
  await act(async () => tapLabel(view, "Garden A 못 간 곳 메뉴"));
  await act(async () => tapText(view, "다녀온 곳으로 바꾸기"));
  assert.deepEqual(ids(), ["a"]);
  assert.equal(view.store.trips[0].days[0].items[0].visitedOn, "2026-11-14");
  await act(async () => tapLabel(view, "사우나와 샤워 못 간 곳 메뉴"));
  await act(async () => tapText(view, "못 간 곳에서 지우기"));
  assert.deepEqual([...view.store.trips[0].skipped.map((x) => x.entry.id)], ["b"]);
  await act(async () => tapText(view, "되돌리기"));
  assert.equal(view.store.trips[0].skipped.length, 2);
  await act(async () => view.tree.unmount());
});

test("schedule: after midnight yesterday's unticked stops can still be marked 못 갔어요 or 다녀왔어요", async () => {
  const flight = { id: "fly", name: "비행기", time: "07:00", anchorKey: "flight-1" };
  const stop = (id, name, time) => ({ id, name, time });
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: "2026-11-13", end: "2026-11-15", candidates: [], inspirations: [], importedPlaces: [],
    days: [
      { date: "2026-11-13", items: [flight, stop("a", "Garden A", "10:00"), stop("b", "Museum B", "19:00")] },
      { date: "2026-11-14", items: [] },
      { date: "2026-11-15", items: [stop("c", "Tower C", "10:00")] },
    ],
  };
  const h = harness({ tripId: "paris", date: "2026-11-13" }, JSON.stringify([trip]));
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const day = () => view.store.trips[0].days[0].items;
  // A flight never holds the card up.
  assert.ok(words(view.tree).includes("2곳 남음"));
  await act(async () => tapLabel(view, "Garden A 못 갔어요"));
  assert.deepEqual([...view.store.trips[0].skipped.map((x) => [x.date, x.entry.id].join())], ["2026-11-13,a"]);
  assert.ok(words(view.tree).includes("1곳 남음"));
  await act(async () => tapLabel(view, "Museum B 다녀왔어요"));
  assert.ok(day().find((e) => e.id === "b").visitedOn);
  assert.ok(!words(view.tree).includes("여기 다녀왔나요?"));
  await act(async () => view.tree.unmount());
  const later = await mountScreen(harness({ tripId: "paris", date: "2026-11-15" }, JSON.stringify([trip])), "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  assert.ok(!words(later.tree).includes("못 갔어요"));
  await act(async () => later.tree.unmount());
});

test("schedule: a 못 간 곳 is dragged like any stop, others can pass it, and 되돌리기 brings the order back", async () => {
  const date = "2026-11-14";
  const trip = {
    id: "paris", name: "Paris", city: "Paris", start: date, end: date, candidates: [], inspirations: [], importedPlaces: [],
    days: [{ date, skipMeals: [], items: [["a", "Garden A", "10:00"], ["b", "Museum B", "15:00"], ["c", "Tower C", "17:00"]].map(([id, name, time]) => ({ id, name, time })) }],
    skipped: [{ date, entry: { id: "x", name: "Market X", time: "11:00" }, next: "b", skippedAt: "2026-11-14T03:00:00.000Z" }],
  };
  const h = harness({ tripId: "paris", date }, JSON.stringify([trip]));
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const rows = () => {
    const seen = new Set();
    return view.tree.root.findAll((n) => n.props.id && n.props.boxes && !seen.has(n.props.id) && seen.add(n.props.id));
  };
  const order = () => rows().map((n) => n.props.id).filter((id) => !id.startsWith("slot:")).join();
  /** Hold `id`, move it over row `over`, let go. */
  const drag = async (id, over) => {
    const list = rows();
    list.forEach((n, i) => (n.props.boxes.current[n.props.id] = { y: i * 50, h: 50 }));
    const at = (k) => list.findIndex((n) => n.props.id === k);
    const by = (at(over) - at(id)) * 50 + (at(over) > at(id) ? 5 : -5);
    const { api } = list.find((n) => n.props.api).props;
    await act(async () => api.current.start(id, 400, false));
    await act(async () => api.current.move(by, 400));
    await act(async () => api.current.end());
  };
  assert.equal(order(), "a,missed:x,b,c");
  await drag("missed:x", "c");
  assert.equal(order(), "a,b,c,missed:x");
  assert.equal(view.store.trips[0].days[0].items.map((e) => e.time).join(), "10:00,15:00,17:00");
  await act(async () => tapText(view, "되돌리기"));
  assert.equal(order(), "a,missed:x,b,c");
  // Moving a stop past it leaves the 못 간 곳 where it is.
  await drag("b", "missed:x");
  assert.equal(order(), "a,b,missed:x,c");
  await act(async () => tapText(view, "되돌리기"));
  assert.equal(order(), "a,missed:x,b,c");
  await drag("a", "c");
  assert.equal(order(), "missed:x,b,c,a");
  await act(async () => tapText(view, "되돌리기"));
  assert.equal(order(), "a,missed:x,b,c");
  assert.equal(view.store.trips[0].days[0].items.map((e) => e.time).join(), "10:00,15:00,17:00");
  await act(async () => view.tree.unmount());
});

test("a stop's memo is written and changed on the schedule itself, and only the memo changes", async () => {
  const auto = "게시물에서 고른 장소예요. 지도에서 방문할 지점이 맞는지 확인해 주세요.";
  const saved = (id, name, extra = {}) => ({
    id, name, category: "", area: "Sydney", description: auto, image: "", sourcePostIds: [], matchStatus: "confirmed", query: `${name}, Sydney`, ...extra,
  });
  const date = "2026-12-28";
  const stop = (id, name, extra = {}) => ({ id, time: "14:00", name, ...extra });
  const trip = {
    id: "syd", name: "Sydney", city: "Sydney", start: date, end: date, candidates: ["opera", "bar"], inspirations: [],
    importedPlaces: [saved("opera", "Opera House"), saved("bar", "Opera Bar", { note: "해 질 때" })],
    days: [{ date, items: [
      stop("a", "Opera House", { placeId: "opera" }),
      stop("b", "Opera Bar", { location: { label: "Opera Bar", query: "Opera Bar, Sydney", description: auto, placeId: "bar" } }),
      stop("c", "Walk", { location: { label: "Walk", query: "The Rocks, Sydney", description: "골목 산책" } }),
      stop("d", "Free time"),
    ] }],
  };
  const view = await mountScreen(harness({ tripId: "syd", date }, JSON.stringify([trip])), "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const now = () => view.store.trips.find((t) => t.id === "syd");
  const start = JSON.parse(JSON.stringify(now()));
  await unfold(view);
  assert.equal(words(view.tree).includes("게시물에서 고른 장소예요"), false);
  assert.ok(words(view.tree).includes("해 질 때"));
  assert.ok(words(view.tree).includes("골목 산책"));
  const field = () => view.tree.root.findAllByType("TextInput").find((n) => n.props.accessibilityLabel === "일정 메모");
  const write = async (label, text) => {
    await act(async () => tapLabel(view, label));
    await act(async () => field().props.onChangeText(text));
    await act(async () => tapText(view, "메모 저장"));
    assert.equal(field(), undefined);
  };
  // A saved place: its memo, and nothing else in the trip.
  await write("Opera House 메모 쓰기", "투어 10시");
  const want = JSON.parse(JSON.stringify(start));
  want.importedPlaces[0].note = "투어 10시";
  assert.deepEqual(JSON.parse(JSON.stringify(now())), want);
  assert.ok(words(view.tree).includes("투어 10시"));
  await act(async () => tapText(view, "되돌리기"));
  assert.deepEqual(JSON.parse(JSON.stringify(now())), start);
  // An existing memo opens with its text; closing without saving keeps both the memo and the draft.
  await act(async () => tapLabel(view, "Opera Bar 내 메모: 해 질 때. 눌러서 고치기"));
  assert.equal(field().props.value, "해 질 때");
  await act(async () => field().props.onChangeText("해 질 때, 바깥 자리"));
  await act(async () => tapLabel(view, "Opera Bar · 메모 닫기"));
  assert.deepEqual(JSON.parse(JSON.stringify(now())), start);
  await act(async () => tapLabel(view, "Opera Bar 내 메모: 해 질 때. 눌러서 고치기"));
  assert.equal(field().props.value, "해 질 때, 바깥 자리");
  await act(async () => tapText(view, "메모 저장"));
  assert.equal(now().importedPlaces[1].note, "해 질 때, 바깥 자리");
  // A stop with no saved place keeps the memo itself; its description is there to edit, not lost.
  await act(async () => tapLabel(view, "Walk 메모 쓰기"));
  assert.equal(field().props.value, "골목 산책");
  await act(async () => field().props.onChangeText("골목 산책, 토요일 시장"));
  await act(async () => tapText(view, "메모 저장"));
  assert.equal(now().days[0].items[2].note, "골목 산책, 토요일 시장");
  await write("Free time 메모 쓰기", "쉬기");
  assert.equal(now().days[0].items[3].note, "쉬기");
  await write("Free time 이 일정 메모: 쉬기. 눌러서 고치기", "낮잠");
  assert.equal(now().days[0].items[3].note, "낮잠");
  await act(async () => view.tree.unmount());
});

test("transit is asked for the day and hour of the plan, and a ferry is called a ferry", async () => {
  const sent = [];
  const h = harness({}, null, {
    routeFetcher: async (_url, config) => {
      const b = JSON.parse(config.body);
      sent.push(b);
      return {
        ok: true,
        json: async () => ({
          mode: b.mode, durationSeconds: 3914, distanceMeters: 22500, ferry: true, ferrySeconds: 1800, departAt: b.departAt,
          quicker: { durationSeconds: 1704, distanceMeters: 10724, leavesAt: "14:00", ferry: true },
          retrievedAt: new Date().toISOString(),
        }),
      };
    },
  });
  const { RouteTime } = h.load("src/routeTimeUI.tsx");
  let tree;
  await act(async () => {
    tree = create(React.createElement(RouteTime, { from: "W", to: "M", mode: "transit", departAt: "2026-12-28T21:00" }));
  });
  assert.equal(sent[0].departAt, "2026-12-28T21:00");
  assert.ok(Number.isFinite(sent[0].utcOffsetMinutes));
  const text = words(tree);
  for (const part of ["오후 2시에 떠나는 페리를 타면 29분", "오후 9시 출발", "배 타는 시간 30분"]) assert.ok(text.includes(part), part + " / " + text);
  await act(async () => tree.update(React.createElement(RouteTime, { from: "W", to: "M", mode: "walking", departAt: "2026-12-28T21:00" })));
  assert.equal(sent[1].departAt, undefined);
  await act(async () => tree.unmount());
  // Leaving around noon, the two o'clock boat is the answer itself.
  await act(async () => {
    tree = create(React.createElement(RouteTime, { from: "W", to: "M", mode: "transit", departAt: "2026-12-28T12:30", compact: true, line: true }));
  });
  assert.ok(words(tree).includes("페리 29분"), words(tree));
  await act(async () => tree.unmount());
  const { departAt } = h.load("src/timeOfDay.ts");
  const items = [{ id: "a", time: "12:01", name: "a" }, { id: "b", time: "15:40", name: "b", part: "저녁" }];
  assert.equal(departAt(undefined, "2026-12-28", items, 0), "2026-12-28T12:30");
  assert.equal(departAt(undefined, "2026-12-28", items, 1), "2026-12-28T18:30");
});
test("a stop in Shanghai opens 고덕지도 from its place screen, by street address", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.city = "Shanghai"; t.country = "China";
  t.days[0].items = [{ id: "sh", time: "10:00", name: "Test Books", tag: "shopping", location: { label: "Test Books", query: "Test Books, 上海市福州路465号 2层", description: "" } }];
  const h = harness({ tripId: t.id, placeId: "entry:sh", date: t.days[0].date }, JSON.stringify(source));
  const view = await mountScreen(h, "src/app/trip/[tripId]/place/[placeId].tsx");
  await act(async () => tapText(view, "고덕지도에서 보기"));
  assert.equal(h.openedUrls.at(-1), "iosamap://poi?sourceApplication=afield&name=" + encodeURIComponent("上海市福州路465号") + "&dev=0");
  assert.ok(!words(view.tree).includes("구글 지도에서 보기"));
});
test("adding a place in Shanghai uses 고덕지도 and the link copied there, never Google", async () => {
  const seed = harness({}), source = JSON.parse(JSON.stringify(seed.load("src/data.ts").trips));
  const t = source[0];
  t.city = "Shanghai"; t.country = "China";
  const asked = [];
  const link = "http://wb.amap.com/?p=" + encodeURIComponent("B0TEST,31.2345,121.4567,测试书店,福州路465号,310101");
  const options = { clipboard: "", fetcher: async (url) => (asked.push(String(url)), { ok: true, json: async () => ({ url: link }) }) };
  const h = harness({ tripId: t.id }, JSON.stringify(source), options);
  const view = await mountScreen(h, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const trip = view.store.trips[0];
  let saved, sheet;
  await act(async () => {
    sheet = create(React.createElement(h.load("src/quickAddUI.tsx").QuickAdd, { trip, day: trip.days[0], onSave: (days) => ((saved = days), "") }));
  });
  const v = { tree: sheet };
  await act(async () => sheet.root.findAllByType("TextInput")[0].props.onChangeText("Test Books"));
  await act(async () => new Promise((r) => setTimeout(r, 800)));
  assert.ok(!words(sheet).includes("구글"));
  await act(async () => tapText(v, "고덕지도에서 ‘Test Books’ 찾기 ↗"));
  assert.match(h.openedUrls.at(-1), /^iosamap:\/\/poi/);
  await act(async () => tapText(v, "복사한 장소 가져오기"));
  assert.ok(words(sheet).includes("복사한 고덕지도 링크가 없어요"));
  assert.equal(asked.length, 0);
  options.clipboard = "测试书店 https://surl.amap.com/abc123";
  await act(async () => tapText(v, "복사한 장소 가져오기"));
  assert.ok(words(sheet).includes("测试书店"));
  assert.ok(asked.every((u) => u.endsWith("/amap-link")));
  const add = sheet.root.findAll((n) => n.props.accessibilityRole === "button" && /추가/.test(n.findAllByType("Text").map((x) => x.children.join("")).join("")));
  await act(async () => add.at(-1).props.onPress());
  assert.match(saved[0].items.find((e) => e.name === "测试书店").location.query, /上海市福州路465号/);
  await act(async () => { sheet.unmount(); view.tree.unmount(); });
});
