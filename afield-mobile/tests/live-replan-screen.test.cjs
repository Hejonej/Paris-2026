// Screen-level Live Replanning flow (itinerary → options → proposal → approve → undo).
// Harness copied from candidates-screen.test.cjs with a controllable clock.
process.env.TZ = "Asia/Seoul";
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
  const storage = {
    getItem: async () => raw,
    setItem: async (k, v) => {
      raw = v;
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
  native.StyleSheet = { create: (x) => x };
  native.Alert = { alert: () => {} };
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
          useLocalSearchParams: () => params,
          useGlobalSearchParams: () => params,
          useRouter: () => router,
          useNavigation: () => stackNavigation,
          useFocusEffect: (callback) => React.useEffect(callback, [callback]),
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
          super(...(args.length ? args : [options.now ?? "2026-11-14T00:00:00Z"]));
        }
        static now() {
          return options.now ?? globalThis.Date.now();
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
const NOW = Date.UTC(2026, 11, 20, 4, 40); // 15:40 Melbourne
const L = (q) => ({ label: q, query: q + " Melbourne", description: "" });
function melbourne() {
  return [{
    id: "mel", name: "Melbourne", city: "Melbourne", country: "Australia",
    start: "2026-12-20", end: "2026-12-22", candidates: [],
    planning: {
      pace: "balanced", mode: "mixed", start: "09:00", end: "20:00", lunch: "12:30",
      dinner: "18:30", rest: "16:30", buffer: 30, selectedIds: [], mustIds: [],
      durations: {}, stays: [], flights: [],
      fixed: [{ id: "r", name: "Dinner booking", date: "2026-12-20", time: "17:00", duration: 90, query: "R" }],
      notes: "",
    },
    days: [
      { date: "2026-12-20", items: [
        { id: "cafe", time: "13:00", name: "Cafe", location: L("Cafe"), visitedOn: "2026-12-20" },
        { id: "book", time: "15:30", name: "Bookshop", location: L("Bookshop") },
        { id: "dinner", time: "17:00", name: "Dinner booking", location: L("R") },
      ] },
      { date: "2026-12-21", items: [] },
      { date: "2026-12-22", items: [] },
    ],
  }];
}
const texts = (tree) => tree.root.findAll((n) => n.type === "Text").map((n) => [].concat(n.props.children).join(""));
function pressLabel(tree, label) {
  const n = tree.root.findAll((x) => typeof x.props.onPress === "function" && x.props.accessibilityLabel === label)[0];
  if (!n) throw Error("no " + label);
  return n.props.onPress();
}
function pressText(tree, text) {
  let n = tree.root.findAll((x) => x.type === "Text" && [].concat(x.props.children).join("") === text)[0];
  while (n && typeof n.props.onPress !== "function") n = n.parent;
  if (!n) throw Error("no action for " + text);
  return n.props.onPress();
}
async function mountWith(h, file) {
  const { TripProvider, useTrips } = h.load("src/store.tsx");
  const Screen = h.load(file).default;
  let store, tree;
  function Watch() { store = useTrips(); return null; }
  await act(async () => {
    tree = create(React.createElement(TripProvider, null, React.createElement(Watch), React.createElement(Screen)));
  });
  return { tree, get store() { return store; } };
}
test("itinerary → 못 가요 → option → proposal → approve → undo, in 3 taps", async () => {
  const raw = JSON.stringify(melbourne());
  const h1 = harness({ tripId: "mel", date: "2026-12-20" }, raw, { now: NOW });
  const it = await mountWith(h1, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  const t1 = texts(it.tree);
  assert.ok(t1.includes("지금 15:40"), "now line in Melbourne time");
  // DONE and reservation rows have no 못 가요 action
  assert.throws(() => pressLabel(it.tree, "Cafe 못 가게 됐어요 · 다시 계획"));
  assert.throws(() => pressLabel(it.tree, "Dinner booking 못 가게 됐어요 · 다시 계획"));
  await act(async () => pressLabel(it.tree, "Bookshop 못 가게 됐어요 · 다시 계획")); // tap 1
  const sheet = texts(it.tree);
  for (const o of ["다른 날 꼭 가기", "가능하면 내일 이후로", "오늘 남은 일정까지 다시", "이번 여행에서 빼기", "직접 날짜·시간 정하기"])
    assert.ok(sheet.includes(o), o);
  await act(async () => pressText(it.tree, "가능하면 내일 이후로")); // tap 2
  const nav = h1.navigation.at(-1);
  assert.equal(nav.pathname, "/trip/[tripId]/live-replan");
  await act(async () => it.tree.unmount());

  const h2 = harness(nav.params, h1.raw, { now: NOW });
  const screen = await mountWith(h2, "src/app/trip/[tripId]/live-replan.tsx");
  const t2 = texts(screen.tree);
  assert.ok(t2.some((t) => t.startsWith("멜버른 12/20 (일) 15:40 기준")), t2.join("|"));
  assert.ok(t2.includes("? 운영시간·휴무 미확인"));
  assert.ok(t2.includes("1개 변경 적용"));
  assert.ok(t2.some((t) => /그대로 두는 일정 \d+개/.test(t)));
  assert.equal(JSON.parse(h2.raw)[0].days[0].items.length, 3, "nothing applied before approval");
  await act(async () => pressText(screen.tree, "1개 변경 적용")); // tap 3
  const done = h2.navigation.at(-1);
  assert.ok(done.params.liveApplied);
  const saved = JSON.parse(h2.raw)[0];
  assert.deepEqual(saved.days[0].items.map((e) => e.id), ["cafe", "dinner"]);
  assert.equal(saved.days.flatMap((d) => d.items).filter((e) => e.id === "book").length, 1);
  await act(async () => screen.tree.unmount());

  const h3 = harness({ tripId: "mel", date: "2026-12-20" }, h2.raw, { now: NOW });
  const back = await mountWith(h3, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  assert.ok(texts(back.tree).includes("1곳 옮김"));
  await act(async () => pressLabel(back.tree, "방금 변경 되돌리기"));
  assert.deepEqual(JSON.parse(h3.raw)[0].days, melbourne()[0].days);
  await act(async () => back.tree.unmount());
});
test("drop keeps the place in the held list and it can be re-placed", async () => {
  const h = harness({ tripId: "mel", date: "2026-12-20", entryId: "book", intent: "drop" }, JSON.stringify(melbourne()), { now: NOW });
  const screen = await mountWith(h, "src/app/trip/[tripId]/live-replan.tsx");
  assert.ok(texts(screen.tree).includes("이번 여행에서 제외"));
  await act(async () => pressText(screen.tree, "1개 변경 적용"));
  await act(async () => screen.tree.unmount());
  const h2 = harness({ tripId: "mel", date: "2026-12-21" }, h.raw, { now: NOW });
  const it = await mountWith(h2, "src/app/trip/[tripId]/(tabs)/itinerary.tsx");
  assert.ok(texts(it.tree).includes("보류·제외한 곳 1"));
  await act(async () => pressLabel(it.tree, "Bookshop 다시 배치"));
  assert.equal(h2.navigation.at(-1).params.intent, "prefer_later");
  await act(async () => it.tree.unmount());
});
