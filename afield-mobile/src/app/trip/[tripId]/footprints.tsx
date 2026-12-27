import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import MapView from "react-native-maps";
import Svg, { Path } from "react-native-svg";
import { captureRef } from "react-native-view-shot";
import { Pedometer } from "expo-sensors";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "../../../appHeader";
import { DetailBack } from "../../../back";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { dateLabel, type JournalEntry } from "../../../data";
import { diaryDays } from "../../../journalDiary";
import { JournalPhoto, PhotoViewer } from "../../../journalUI";
import { citiesOn, cityName } from "../../../segments";
import { ui } from "../../../theme";
import { locatePlaces } from "../../../liveRoutes";
import { mainPoints, spreadPins } from "../../../dayMap";
import type { LatLng } from "../../../dayGroups";
import {
  cardRegion,
  dayFootprints,
  dayWindow,
  emptyMemory,
  loadMemory,
  pathKm,
  rememberGeo,
  stepLine,
  walkPlan,
  type FootprintMemory,
  type Walk,
} from "../../../footprints";
import { localToday } from "../../../planner";

// Hearts (12-25 user pick): a heart narrows at the bottom, so it is drawn larger than its number needs.
const PIN = 36;
const PIN_ON = 44;
// Least distance between two pins, so a neighbour never covers a number.
const PIN_GAP = 31;
// What lies on the map: the replay button above, the summary (or the picked place) below.
const TOP = 48;
const BOTTOM = 96;
type Steps =
  | { state: "loading" }
  | { state: "ok"; steps: number }
  /** `help`: something the traveler can fix, so it is worth a line on screen. */
  | { state: "none"; help?: string };

const Line = Animated.createAnimatedComponent(Path);
/**
 * The way walked, drawn from number to number. It lies over the still map instead of in it:
 * the map can only take a line off and put a new one on, which blinks.
 */
function Trail({ walk, size, playKey }: { walk: Walk; size: { width: number; height: number }; playKey: number }) {
  const left = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    left.setValue(1);
    let clock = 0;
    const play = Animated.sequence(
      walk.legs.map((leg) => {
        const delay = leg.start - clock;
        clock = leg.start + leg.duration;
        return Animated.timing(left, {
          toValue: 1 - leg.until,
          delay,
          duration: leg.duration,
          easing: Easing.inOut(Easing.quad),
          // Drawing a line is not something the native driver can animate.
          useNativeDriver: false,
        });
      }),
    );
    play.start();
    return () => play.stop();
  }, [walk, playKey]);
  if (!walk.length) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={size.width} height={size.height}>
        <Line
          d={walk.d}
          fill="none"
          stroke="rgb(61,61,58)"
          strokeOpacity={0.62}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeDasharray={[walk.length, walk.length + 1]}
          strokeDashoffset={left.interpolate({ inputRange: [0, 1], outputRange: [0, walk.length] })}
        />
      </Svg>
    </View>
  );
}

function Pin({
  x,
  y,
  number,
  name,
  selected,
  delay,
  playKey,
  onPress,
}: {
  x: number;
  y: number;
  number: number;
  name: string;
  selected: boolean;
  delay: number;
  playKey: number;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    scale.setValue(1.7);
    opacity.setValue(0);
    const t = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }, delay + 100);
    const play = Animated.sequence([
      Animated.delay(delay),
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 140, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, friction: 7, tension: 120, useNativeDriver: true }),
      ]),
    ]);
    play.start();
    return () => {
      clearTimeout(t);
      play.stop();
    };
  }, [playKey, delay]);
  const size = selected ? PIN_ON : PIN;
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: x - size / 2,
        top: y - size / 2,
        zIndex: selected ? 2 : 1,
        opacity,
        transform: [{ scale }],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${number}번 ${name}`}
        accessibilityState={{ selected }}
        hitSlop={4}
        onPress={onPress}
        style={[st.pin, { width: size, height: size }]}
      >
        <Ionicons name="heart" size={size} color="#FFFFFF" style={[st.heart, st.heartEdge]} />
        <Ionicons name="heart" size={size - 5} color={selected ? ui.ink : ui.heart} style={[st.heart, { left: 2.5, top: 2.5 }]} />
        <Text allowFontScaling={false} style={[st.pinText, { marginTop: -3, color: "#FFFFFF" }, selected && { fontSize: 17 }]}>
          {number}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export default function Footprints() {
  const { tripId, date } = useTripParams();
  const { trips } = useTrips();
  const router = useRouter();
  const trip = trips.find((t) => t.id === tripId);
  const day = trip?.days.find((d) => d.date === date) || trip?.days[0];
  const [memory, setMemory] = useState<FootprintMemory>(emptyMemory());
  const [loaded, setLoaded] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [locating, setLocating] = useState(false);
  const [steps, setSteps] = useState<Steps>({ state: "loading" });
  const [points, setPoints] = useState<{ x: number; y: number }[]>([]);
  const [playKey, setPlayKey] = useState(0);
  const [selected, setSelected] = useState("");
  const [viewing, setViewing] = useState<JournalEntry | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const map = useRef<MapView>(null);
  const scroll = useRef<ScrollView>(null);
  const picture = useRef<View>(null);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = { width: width - 32, height: Math.round(Math.min(420, width * 0.95)) };

  const prints = useMemo(
    () => (trip && day ? dayFootprints(trip, day, memory) : []),
    [trip, day, memory],
  );
  const placed = prints.filter((f) => memory.geo[f.query]);
  const coords: LatLng[] = placed.map((f) => memory.geo[f.query]);
  const near = mainPoints(coords);
  const region = useMemo(
    () => cardRegion(near, size, TOP, BOTTOM),
    [JSON.stringify(coords), size.width, size.height],
  );
  // Neighbours a few steps apart are nudged so that every number can be read.
  const shown = useMemo(
    () => (region ? spreadPins(coords, region.longitudeDelta, size.width, PIN_GAP) : coords),
    [region],
  );
  const photos = useMemo(
    () => (trip && day ? diaryDays(trip).find((d) => d.date === day.date)?.photos || [] : []),
    [trip, day],
  );
  const today = trip ? localToday() : "";
  const title = day && day.date === today ? "오늘의 발자취" : "이날의 발자취";

  useEffect(() => {
    loadMemory().then((m) => {
      setMemory(m);
      setLoaded(true);
    });
  }, []);

  // Find coordinates for visited places not yet on the map.
  useEffect(() => {
    if (!loaded) return;
    const missing = [...new Set(prints.map((f) => f.query).filter((q) => q && !memory.geo[q]))];
    if (!missing.length) return;
    const controller = new AbortController();
    setLocating(true);
    setGeoError("");
    locatePlaces(missing, controller.signal)
      .then(async (found) => {
        await rememberGeo(found);
        setMemory((m) => ({ ...m, geo: { ...m.geo, ...Object.fromEntries(found) } }));
        if (found.size < missing.length)
          setGeoError(`${missing.length - found.size}곳은 지도에서 위치를 찾지 못했어요.`);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setGeoError("지도 위치를 불러오지 못했어요. 인터넷 연결 후 다시 열어 주세요.");
      })
      .finally(() => setLocating(false));
    return () => controller.abort();
  }, [loaded, prints.map((f) => f.query).join("|")]);

  // Steps walked that day, from the phone's motion data.
  useEffect(() => {
    if (!day) return;
    let alive = true;
    const set = (v: Steps) => alive && setSteps(v);
    (async () => {
      const w = dayWindow(day.date);
      if (w.future) return set({ state: "none" });
      if (Platform.OS !== "ios")
        return set({ state: "none" });
      try {
        if (!(await Pedometer.isAvailableAsync()))
          return set({ state: "none" });
        const p = await Pedometer.requestPermissionsAsync();
        if (!p.granted)
          return set({
            state: "none",
            help: "걸음 수를 보려면 설정 > 개인정보 보호 > 동작 및 피트니스에서 Expo Go를 켜 주세요.",
          });
        if (Date.now() - w.start.getTime() > 7 * 86400000)
          return set({ state: "none" });
        const r = await Pedometer.getStepCountAsync(w.start, w.end);
        set({ state: "ok", steps: r.steps });
      } catch {
        set({ state: "none" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [day?.date]);

  const measure = useCallback(async () => {
    if (!map.current || !coords.length) return;
    try {
      const pts = await Promise.all(
        shown.map((c) => map.current!.pointForCoordinate({ latitude: c.lat, longitude: c.lng })),
      );
      const next = pts.map((p) => ({ x: p.x, y: p.y }));
      // The map reports more than once; the same spots must not start the walk again.
      setPoints((now) =>
        now.length === next.length && now.every((p, i) => Math.hypot(p.x - next[i].x, p.y - next[i].y) < 1) ? now : next,
      );
    } catch {}
  }, [shown]);

  const walk = useMemo(() => walkPlan(points), [points]);

  if (!trip || !day)
    return (
      <View style={{ flex: 1, backgroundColor: ui.bg }}>
        <AppHeader title="" line={false} backContent={<DetailBack bare />} />
        <Text style={[st.body, { padding: 20 }]}>여행이나 날짜를 찾지 못했어요.</Text>
      </View>
    );
  const km = pathKm(near);
  const kmLine = km < 0.05 ? "" : `${km < 10 ? km.toFixed(1) : Math.round(km)}`;
  const far = coords.length - near.length;
  const city = cityName(citiesOn(trip, day.date).at(-1)?.city || "");
  const under = [dateLabel(day.date), city].filter(Boolean).join(" · ");
  const picked = prints.find((f) => f.entryId === selected);
  const pickedPhoto = picked && photos.find((p) => p.entryId === picked.entryId);
  const kindLine = (f: (typeof prints)[number]) =>
    f.kind + (memory.geo[f.query] || locating || !loaded ? "" : " · 지도 위치 없음");
  const mapReady = !!region && loaded && !locating;

  function pick(id: string, fromList = false) {
    setSelected((now) => (now === id ? "" : id));
    if (fromList) scroll.current?.scrollTo({ y: 0, animated: true });
  }
  async function share() {
    if (sharing) return;
    setSelected("");
    setSharing(true);
    setShareError("");
    const words = [`${title} · ${under}`, ...prints.map((f, i) => `${i + 1}. ${f.name}`)].join("\n");
    try {
      // One beat for the replay button to leave the picture.
      await new Promise((done) => setTimeout(done, 120));
      const file =
        Platform.OS === "ios" && picture.current
          ? await captureRef(picture, { format: "png", result: "tmpfile" }).catch(() => "")
          : "";
      setSharing(false);
      await Share.share(file ? { url: file.startsWith("file://") ? file : `file://${file}` } : { message: words });
    } catch {
      setShareError("공유하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <AppHeader
        title=""
        line={false}
        backContent={<DetailBack bare />}
        right={
          prints.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title} 공유`}
              accessibilityState={{ disabled: sharing }}
              onPress={() => void share()}
              style={st.icon}
            >
              <Ionicons name="share-outline" size={24} color={ui.ink} />
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <View ref={picture} collapsable={false} style={{ backgroundColor: ui.bg, paddingBottom: 14 }}>
          <View style={st.head}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.muted}>{under}</Text>
              <Text accessibilityRole="header" style={st.title}>{title}</Text>
            </View>
            {!!photos.length && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`이날 기록 사진 ${photos.length}장 보기`}
                onPress={() => setViewing(photos[0])}
                style={{ width: photos.length > 1 ? 112 : 82, height: 88 }}
              >
                {photos.length > 1 && (
                  <View style={[st.photo, st.photoBack]}>
                    <JournalPhoto uri={photos[1].photoUri!} label="기록 사진" style={{ width: 58, height: 58, borderRadius: 13 }} />
                  </View>
                )}
                <View style={[st.photo, st.photoFront]}>
                  <JournalPhoto uri={photos[0].photoUri!} label="기록 사진" style={{ width: 72, height: 72, borderRadius: 15 }} />
                </View>
              </Pressable>
            )}
          </View>

          {!!prints.length && (
            <View style={st.shadow}>
              <View style={[st.card, { height: size.height }]}>
                {mapReady ? (
                  <>
                    <MapView
                      key={day.date + placed.map((f) => f.entryId).join("|")}
                      ref={map}
                      style={{ flex: 1 }}
                      initialRegion={region}
                      mapType={Platform.OS === "ios" ? "mutedStandard" : "standard"}
                      scrollEnabled={false}
                      zoomEnabled={false}
                      rotateEnabled={false}
                      pitchEnabled={false}
                      toolbarEnabled={false}
                      showsPointsOfInterest={false}
                      legalLabelInsets={{ top: 0, left: 10, right: 0, bottom: 72 }}
                      onPress={() => setSelected("")}
                      onMapReady={() => setTimeout(measure, 350)}
                      onRegionChangeComplete={() => void measure()}
                    />
                    <Trail walk={walk} size={size} playKey={playKey} />
                    {points.map((p, i) => {
                      const f = placed[i];
                      return f ? (
                        <Pin
                          key={f.entryId}
                          x={p.x}
                          y={p.y}
                          number={prints.indexOf(f) + 1}
                          name={f.name}
                          selected={f.entryId === selected}
                          delay={walk.stampAt[i]}
                          playKey={playKey}
                          onPress={() => pick(f.entryId)}
                        />
                      ) : null;
                    })}
                    {!sharing && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="발자취 처음부터 다시 보기"
                        hitSlop={6}
                        onPress={() => {
                          setSelected("");
                          setPlayKey((k) => k + 1);
                        }}
                        style={st.replay}
                      >
                        <Ionicons name="refresh" size={16} color={ui.ink} />
                        <Text style={{ fontSize: 16, color: ui.ink }}>다시 보기</Text>
                      </Pressable>
                    )}
                  </>
                ) : (
                  <View style={st.empty}>
                    <Text style={[st.muted, { textAlign: "center" }]}>
                      {locating || !loaded
                        ? "지도에서 다녀온 곳을 찾는 중…"
                        : geoError || "지도에 표시할 위치가 없어요."}
                    </Text>
                  </View>
                )}
                {picked ? (
                  <View style={[st.over, st.place]}>
                    {!!pickedPhoto && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${picked.name} 사진 크게 보기`}
                        onPress={() => setViewing(pickedPhoto)}
                      >
                        <JournalPhoto uri={pickedPhoto.photoUri!} label={`${picked.name} 기록 사진`} style={{ width: 56, height: 56, borderRadius: 13 }} />
                      </Pressable>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={st.name} numberOfLines={1}>{picked.name}</Text>
                      <Text style={st.muted} numberOfLines={1}>{kindLine(picked)}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={() => setSelected("")} style={st.icon}>
                      <Ionicons name="close" size={20} color={ui.muted} />
                    </Pressable>
                  </View>
                ) : (
                  <View style={[st.over, st.bar]}>
                    <Text style={st.stat} numberOfLines={1} adjustsFontSizeToFit>
                      <Text style={st.value}>{prints.length}</Text>곳 방문
                    </Text>
                    {mapReady && !!kmLine && (
                      <>
                        <View style={st.split} />
                        <Text style={st.stat} numberOfLines={1} adjustsFontSizeToFit>
                          약 <Text style={st.value}>{kmLine}</Text>km
                        </Text>
                      </>
                    )}
                    {steps.state === "ok" && (
                      <>
                        <View style={st.split} />
                        <Text style={st.stat} numberOfLines={1} adjustsFontSizeToFit>
                          <Text style={st.value}>{stepLine(steps.steps).replace("걸음", "")}</Text>걸음
                        </Text>
                      </>
                    )}
                  </View>
                )}
              </View>
            </View>
          )}
        </View>

        {!!shareError && <Text accessibilityRole="alert" style={[st.muted, st.note]}>{shareError}</Text>}
        {mapReady && !!geoError && <Text style={[st.muted, st.note]}>{geoError}</Text>}
        {mapReady && far > 0 && (
          <Text style={[st.muted, st.note]}>{`${far}곳은 멀리 있어 지도 밖에 있어요.`}</Text>
        )}
        {steps.state === "none" && !!steps.help && !!prints.length && (
          <Text style={[st.muted, st.note]}>{steps.help}</Text>
        )}

        {prints.length ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
            <Text accessibilityRole="header" style={st.section}>방문한 곳</Text>
            {prints.map((f, i) => {
              const on = f.entryId === selected;
              return (
                <Pressable
                  key={f.entryId}
                  accessibilityRole="button"
                  accessibilityLabel={`${i + 1}번 ${f.name}, 지도에서 보기`}
                  accessibilityState={{ selected: on }}
                  onPress={() => pick(f.entryId, true)}
                  style={st.row}
                >
                  {i < prints.length - 1 && <View style={st.thread} />}
                  <View style={[st.badge, on && st.on]}>
                    <Text allowFontScaling={false} style={[st.pinText, on && { color: "#FFFFFF" }]}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.name} numberOfLines={1}>{f.name}</Text>
                    <Text style={st.muted} numberOfLines={1}>{kindLine(f)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={{ paddingHorizontal: 20 }}>
            <Text style={st.muted}>
              아직 다녀온 곳이 없어요. 일정에서 장소를 완료로 표시하면 여기에 하루의 발자취가 그려져요.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.navigate({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date: day.date } })
              }
              style={st.toPlan}
            >
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>일정 보기</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
      {!!viewing && <PhotoViewer photos={photos} startId={viewing.id} onClose={() => setViewing(null)} />}
    </View>
  );
}

const st = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 22, color: ui.ink },
  muted: { fontSize: 16, lineHeight: 22, color: ui.muted },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 100, paddingHorizontal: 20, paddingBottom: 14 },
  title: { fontSize: 30, lineHeight: 38, fontWeight: "700", letterSpacing: -0.6, color: ui.ink, marginTop: 2 },
  photo: {
    position: "absolute",
    borderWidth: 3,
    borderColor: "#FFFFFF",
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  photoFront: { left: 0, top: 5, borderRadius: 18, transform: [{ rotate: "-6deg" }] },
  photoBack: { right: 0, top: 4, borderRadius: 16, transform: [{ rotate: "9deg" }] },
  shadow: {
    marginHorizontal: 16,
    borderRadius: 24,
    backgroundColor: ui.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 1,
  },
  card: { borderRadius: 24, overflow: "hidden", backgroundColor: ui.subtle },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, paddingBottom: BOTTOM },
  pin: {
    alignItems: "center",
    justifyContent: "center",
  },
  heart: { position: "absolute", left: 0, top: 0 },
  // A text shadow follows the heart's outline; a view shadow would draw its square.
  heartEdge: { textShadowColor: "rgba(0,0,0,0.3)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  pinText: { fontSize: 14, lineHeight: 18, fontWeight: "700", color: ui.ink, fontVariant: ["tabular-nums"] },
  on: { backgroundColor: ui.ink },
  replay: {
    position: "absolute",
    right: 12,
    top: 12,
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 11,
    paddingRight: 13,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.88)",
  },
  over: { position: "absolute", left: 12, right: 12, bottom: 12, flexDirection: "row", alignItems: "center" },
  bar: {
    minHeight: 50,
    justifyContent: "space-evenly",
    paddingHorizontal: 8,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.93)",
  },
  stat: { flexShrink: 1, fontSize: 16, color: ui.muted },
  value: { fontSize: 17, fontWeight: "700", color: ui.ink },
  split: { width: 1, height: 16, backgroundColor: ui.line },
  place: { minHeight: 74, gap: 12, paddingLeft: 9, paddingVertical: 9, borderRadius: 20, backgroundColor: ui.surface },
  note: { paddingHorizontal: 20, paddingBottom: 8 },
  section: { fontSize: 20, lineHeight: 28, fontWeight: "700", color: ui.ink, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 66, paddingVertical: 8 },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: ui.footprint },
  // Joins one number to the next, like the line on the map.
  thread: { position: "absolute", left: 12.5, top: "50%", marginTop: 17, height: 32, width: 1, backgroundColor: ui.line },
  name: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  toPlan: {
    alignSelf: "flex-start",
    minHeight: 48,
    marginTop: 16,
    paddingHorizontal: 18,
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
});
