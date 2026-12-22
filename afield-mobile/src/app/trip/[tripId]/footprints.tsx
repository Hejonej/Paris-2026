import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import MapView, { Polyline } from "react-native-maps";
import { Pedometer } from "expo-sensors";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { dateLabel } from "../../../data";
import { ui } from "../../../theme";
import { locatePlaces } from "../../../liveRoutes";
import type { LatLng } from "../../../dayGroups";
import {
  dayFootprints,
  dayWindow,
  emptyMemory,
  loadMemory,
  pathKm,
  regionFor,
  rememberGeo,
  stepLine,
  type FootprintMemory,
} from "../../../footprints";
import { localToday } from "../../../planner";

const HEART = "#E5484D";
type Steps =
  | { state: "loading" }
  | { state: "ok"; steps: number }
  | { state: "none"; message: string };

function Stamp({
  x,
  y,
  index,
  delay,
  playKey,
}: {
  x: number;
  y: number;
  index: number;
  delay: number;
  playKey: number;
}) {
  const scale = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    scale.setValue(2.6);
    opacity.setValue(0);
    ring.setValue(0);
    const t = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }, delay + 160);
    Animated.sequence([
      Animated.delay(delay),
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }),
        Animated.spring(scale, {
          toValue: 1,
          friction: 4,
          tension: 140,
          useNativeDriver: true,
        }),
        Animated.timing(ring, {
          toValue: 1,
          duration: 520,
          delay: 140,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
    return () => clearTimeout(t);
  }, [playKey]);
  const size = 40;
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", left: x - size / 2, top: y - size + 4, width: size, height: size }}
    >
      <Animated.View
        style={{
          position: "absolute",
          left: 2,
          top: 6,
          width: size - 4,
          height: size - 4,
          borderRadius: size,
          borderWidth: 2,
          borderColor: HEART,
          opacity: ring.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.7, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.9] }) }],
        }}
      />
      <Animated.View
        style={{
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
          opacity,
          transform: [{ scale }, { rotate: index % 2 ? "8deg" : "-8deg" }],
        }}
      >
        <Ionicons name="heart" size={size} color={HEART} style={{ position: "absolute" }} />
        <Ionicons name="heart-outline" size={size} color="#FFFFFF" style={{ position: "absolute" }} />
        <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 16, marginTop: -2 }}>
          {index + 1}
        </Text>
      </Animated.View>
    </View>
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
  const [lineShown, setLineShown] = useState(false);
  const map = useRef<MapView>(null);
  const { width } = useWindowDimensions();
  const mapHeight = Math.round(Math.min(460, width * 1.05));

  const prints = useMemo(
    () => (trip && day ? dayFootprints(trip, day, memory) : []),
    [trip, day, memory],
  );
  const placed = prints.filter((f) => memory.geo[f.query]);
  const coords: LatLng[] = placed.map((f) => memory.geo[f.query]);
  const region = useMemo(() => regionFor(coords), [JSON.stringify(coords)]);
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
      if (w.future) return set({ state: "none", message: "아직 오지 않은 날이에요." });
      if (Platform.OS !== "ios")
        return set({ state: "none", message: "이 휴대폰에서는 하루 걸음 수를 읽을 수 없어요." });
      try {
        if (!(await Pedometer.isAvailableAsync()))
          return set({ state: "none", message: "이 휴대폰에서는 걸음 수를 쓸 수 없어요." });
        const p = await Pedometer.requestPermissionsAsync();
        if (!p.granted)
          return set({
            state: "none",
            message: "걸음 수를 보려면 설정 > 개인정보 보호 > 동작 및 피트니스에서 Expo Go를 켜 주세요.",
          });
        if (Date.now() - w.start.getTime() > 7 * 86400000)
          return set({ state: "none", message: "아이폰은 최근 7일 걸음 수만 알려줘요." });
        const r = await Pedometer.getStepCountAsync(w.start, w.end);
        set({ state: "ok", steps: r.steps });
      } catch {
        set({ state: "none", message: "걸음 수를 불러오지 못했어요." });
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
        coords.map((c) => map.current!.pointForCoordinate({ latitude: c.lat, longitude: c.lng })),
      );
      setPoints(pts.map((p) => ({ x: p.x, y: p.y })));
    } catch {}
  }, [JSON.stringify(coords)]);

  // Stamp hearts one by one once the map has settled; draw the path after the last one.
  useEffect(() => {
    setLineShown(false);
    if (!points.length) return;
    const t = setTimeout(() => setLineShown(true), 420 * points.length + 500);
    return () => clearTimeout(t);
  }, [points.length, playKey]);

  if (!trip || !day)
    return (
      <View style={{ flex: 1, padding: 20 }}>
        <Text style={{ fontSize: 16, color: ui.ink }}>여행이나 날짜를 찾지 못했어요.</Text>
      </View>
    );
  const km = pathKm(coords);
  const unplaced = prints.filter((f) => !memory.geo[f.query]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: ui.bg }} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14 }}>
        <Text style={{ fontSize: 16, color: ui.muted }}>{dateLabel(day.date)}</Text>
        <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: "800", color: ui.ink, marginTop: 2 }}>
          {title}
        </Text>
      </View>

      <View style={{ flexDirection: "row", paddingHorizontal: 20, gap: 24, marginBottom: 14 }}>
        <View>
          <Text style={{ fontSize: 16, color: ui.muted }}>다녀온 곳</Text>
          <Text style={{ fontSize: 24, fontWeight: "800", color: ui.ink }}>
            {prints.length}
            <Text style={{ fontSize: 16, fontWeight: "600" }}>곳</Text>
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, color: ui.muted }}>걸음 수</Text>
          {steps.state === "ok" ? (
            <Text style={{ fontSize: 24, fontWeight: "800", color: ui.ink }}>{stepLine(steps.steps)}</Text>
          ) : steps.state === "loading" ? (
            <Text style={{ fontSize: 16, color: ui.muted, marginTop: 6 }}>세는 중…</Text>
          ) : (
            <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 4 }}>{steps.message}</Text>
          )}
        </View>
      </View>

      {prints.length === 0 ? (
        <View style={{ paddingHorizontal: 20 }}>
          <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
            아직 다녀온 곳으로 체크한 장소가 없어요. 일정에서 장소 옆 동그라미를 눌러 완료 표시하면 여기에 하트 도장이 찍혀요.
          </Text>
        </View>
      ) : (
        <View style={{ height: mapHeight, backgroundColor: ui.subtle }}>
          {region ? (
            <>
              <MapView
                ref={map}
                style={{ flex: 1 }}
                initialRegion={region}
                scrollEnabled={false}
                zoomEnabled={false}
                rotateEnabled={false}
                pitchEnabled={false}
                toolbarEnabled={false}
                showsPointsOfInterest={false}
                onMapReady={() => setTimeout(measure, 350)}
                onRegionChangeComplete={() => void measure()}
              >
                {lineShown && coords.length > 1 && (
                  <Polyline
                    coordinates={coords.map((c) => ({ latitude: c.lat, longitude: c.lng }))}
                    strokeColor={HEART}
                    strokeWidth={3}
                    lineDashPattern={[6, 6]}
                  />
                )}
              </MapView>
              {points.map((p, i) => (
                <Stamp key={i} x={p.x} y={p.y} index={i} delay={300 + i * 420} playKey={playKey} />
              ))}
            </>
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 20 }}>
              <Text style={{ fontSize: 16, color: ui.muted, textAlign: "center" }}>
                {locating ? "지도에서 다녀온 곳을 찾는 중…" : geoError || "지도에 찍을 위치가 없어요."}
              </Text>
            </View>
          )}
        </View>
      )}

      {!!prints.length && (
        <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
          {!!region && (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 16, color: ui.muted }}>
                {coords.length > 1 ? `도장 사이 직선거리 약 ${km < 10 ? km.toFixed(1) : Math.round(km)}km` : " "}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="하트 도장 다시 찍기"
                onPress={() => setPlayKey((k) => k + 1)}
                style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Ionicons name="refresh" size={16} color={ui.blue} />
                <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>다시 찍기</Text>
              </Pressable>
            </View>
          )}
          {!!geoError && !!region && (
            <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 6 }}>{geoError}</Text>
          )}
          {prints.map((f, i) => {
            const at = f.visitedAt ? new Date(f.visitedAt) : undefined;
            const onMap = !!memory.geo[f.query];
            const n = placed.findIndex((p) => p.entryId === f.entryId);
            return (
              <View
                key={f.entryId}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 10,
                  borderTopWidth: i ? 1 : 0,
                  borderTopColor: ui.line,
                }}
              >
                <View style={{ width: 26, height: 26, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name={onMap ? "heart" : "heart-outline"} size={26} color={HEART} style={{ position: "absolute" }} />
                  {onMap && (
                    <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 11 }}>{n + 1}</Text>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>
                    {at
                      ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")} 체크`
                      : `일정 ${f.time}`}
                    {onMap ? "" : " · 지도 위치 없음"}
                  </Text>
                </View>
              </View>
            );
          })}
          {!!unplaced.length && !geoError && locating && (
            <Text style={{ fontSize: 16, color: ui.muted }}>지도 위치를 찾는 중…</Text>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.navigate({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date: day.date } })
            }
            style={{
              marginTop: 16,
              minHeight: 50,
              borderRadius: 10,
              backgroundColor: ui.ink,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 17, fontWeight: "600" }}>일정으로 돌아가기</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}
