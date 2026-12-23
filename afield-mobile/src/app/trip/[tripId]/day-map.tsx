import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dateLabel } from "../../../data";
import type { LatLng } from "../../../dayGroups";
import { dayMapStops, fitRegion, kmText, legKms, mainPoints, spreadPins, type MapStop } from "../../../dayMap";
import { loadMemory, rememberGeo } from "../../../footprints";
import { locatePlaces } from "../../../liveRoutes";
import { localToday } from "../../../planner";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { ui } from "../../../theme";

const PIN = 28;
const point = (p: LatLng) => ({ latitude: p.lat, longitude: p.lng });

/** Number of the stop (or its icon), the same mark on the map and in the list. */
function Pin({ stop, selected }: { stop: MapStop; selected?: boolean }) {
  const color = selected ? ui.ink : stop.visited ? ui.ink : "#FFFFFF";
  const icon = stop.kind === "flight" ? "airplane" : stop.kind === "transport" ? "bus" : stop.kind === "stay" ? "bed" : undefined;
  return (
    <View style={[st.pin, stop.visited && st.pinDone, selected && st.pinOn]}>
      {icon ? (
        <Ionicons name={icon} size={15} color={color} />
      ) : (
        <Text allowFontScaling={false} style={[st.pinText, { color }]}>{stop.number ?? ""}</Text>
      )}
    </View>
  );
}

/** One day's stops as numbered pins joined in order, with the same list under the map. */
export default function DayMap() {
  const { tripId, date } = useTripParams();
  const { trips } = useTrips();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const trip = trips.find((t) => t.id === tripId);
  const [picked, setPicked] = useState("");
  const wanted = picked || date || localToday();
  const at = Math.max(0, trip?.days.findIndex((d) => d.date === wanted) ?? 0);
  const day = trip?.days[at];
  const [geo, setGeo] = useState<Record<string, LatLng>>();
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState("");
  const [zoom, setZoom] = useState(0);
  const [moved, setMoved] = useState(false);
  const map = useRef<MapView>(null);
  const list = useRef<ScrollView>(null);
  const rowTop = useRef<Record<string, number>>({});
  const size = { width: window.width, height: Math.round(window.height * 0.46) };

  const stops = useMemo(() => (trip && day ? dayMapStops(trip, day) : []), [trip, day]);
  const queries = [...new Set(stops.map((s) => s.query).filter(Boolean))];
  const queryKey = queries.join("|");

  useEffect(() => {
    loadMemory().then((m) => setGeo((g) => ({ ...m.geo, ...g })));
  }, []);
  // Positions already on the phone are used first; only new addresses are looked up, once each.
  const ready = !!geo;
  useEffect(() => {
    if (!geo) return;
    setProblem("");
    const missing = queries.filter((q) => !geo[q]);
    if (!missing.length) return setLocating(false);
    const controller = new AbortController();
    setLocating(true);
    locatePlaces(missing, controller.signal)
      .then(async (found) => {
        await rememberGeo(found);
        if (!controller.signal.aborted) setGeo((g) => ({ ...g, ...Object.fromEntries(found) }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setProblem("지도 위치를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLocating(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, queryKey, attempt]);

  if (!trip || !day)
    return (
      <View style={{ flex: 1, padding: 20, backgroundColor: ui.bg }}>
        <Text style={st.body}>여행이나 날짜를 찾지 못했어요.</Text>
      </View>
    );

  const where = (q: string) => geo?.[q];
  const placed = stops.filter((s) => s.query && where(s.query));
  const points = placed.map((s) => where(s.query)!);
  const near = mainPoints(points);
  const region = fitRegion(near, size);
  const shown = region ? spreadPins(points, zoom || region.longitudeDelta, size.width) : points;
  const legs = legKms(stops, where);
  const total = [...legs.values()].reduce((a, b) => a + b, 0);
  const far = points.length - near.length;
  const waiting = !geo || locating;
  const lost = waiting || problem ? [] : stops.filter((s) => s.query && !where(s.query));

  function go(to: number) {
    setPicked(trip!.days[to].date);
    setSelected("");
    setZoom(0);
    setMoved(false);
    rowTop.current = {};
    list.current?.scrollTo({ y: 0, animated: false });
  }
  function select(stop: MapStop, from: "map" | "list") {
    setSelected(stop.key);
    const p = where(stop.query);
    if (from === "map") list.current?.scrollTo({ y: Math.max(0, (rowTop.current[stop.key] || 0) - 8), animated: true });
    else if (p && region) {
      const close = fitRegion([p], size)!;
      map.current?.animateToRegion(close, 350);
    }
  }
  const arrow = (to: number, icon: "chevron-back" | "chevron-forward", label: string) => {
    const off = !trip.days[to];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => go(to)}
        style={[st.arrow, off && { opacity: 0.25 }]}
      >
        <Ionicons name={icon} size={22} color={ui.ink} />
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <View style={st.head}>
        {arrow(at - 1, "chevron-back", "전날 지도")}
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text accessibilityRole="header" style={st.date}>{dateLabel(day.date)}</Text>
          <Text style={st.muted}>
            {`장소 ${stops.filter((s) => s.number).length}곳`}
            {!waiting && legs.size && !far ? ` · 직선거리로 모두 ${kmText(total)}` : ""}
          </Text>
        </View>
        {arrow(at + 1, "chevron-forward", "다음 날 지도")}
      </View>

      <View style={{ height: size.height, backgroundColor: ui.subtle }}>
        {region && !waiting ? (
          <>
            {/* A new day is a new map: pins are never added to or taken off a map that is on screen. */}
            <MapView
              key={day.date + placed.map((s) => s.key + s.query).join("|")}
              ref={map}
              style={{ flex: 1 }}
              initialRegion={region}
              rotateEnabled={false}
              pitchEnabled={false}
              toolbarEnabled={false}
              onRegionChangeComplete={(r) => {
                setZoom((z) => (Math.abs(r.longitudeDelta / (z || region.longitudeDelta) - 1) > 0.05 ? r.longitudeDelta : z));
                setMoved(
                  Math.abs(r.longitudeDelta / region.longitudeDelta - 1) > 0.15 ||
                    Math.abs(r.longitude - region.longitude) > region.longitudeDelta * 0.1 ||
                    Math.abs(r.latitude - region.latitude) > region.latitudeDelta * 0.1,
                );
              }}
            >
              <Polyline coordinates={shown.map(point)} strokeColor={ui.ink} strokeWidth={2.5} />
              {placed.map((s, i) => (
                <Marker
                  key={s.key}
                  coordinate={point(shown[i])}
                  anchor={{ x: 0.5, y: 0.5 }}
                  zIndex={selected === s.key ? 100 : 1}
                  accessibilityLabel={`${s.number ? `${s.number}번 ` : ""}${s.name}`}
                  onPress={() => select(s, "map")}
                >
                  <Pin stop={s} selected={selected === s.key} />
                </Marker>
              ))}
            </MapView>
            {/* Only once the map was moved, so it never covers a pin of the whole view. */}
            {moved && <Pressable
              accessibilityRole="button"
              accessibilityLabel="하루 동선 전체 보기"
              onPress={() => {
                setSelected("");
                map.current?.animateToRegion(region, 350);
              }}
              style={st.whole}
            >
              <Ionicons name="scan-outline" size={18} color={ui.ink} />
              <Text style={st.wholeText}>전체 보기</Text>
            </Pressable>}
          </>
        ) : (
          <View style={st.empty}>
            <Text style={[st.muted, { textAlign: "center" }]}>
              {waiting
                ? "지도에서 장소를 찾는 중…"
                : problem ||
                  (queries.length ? "지도에서 위치를 찾지 못했어요." : "주소가 정해진 장소가 아직 없어요. 일정에 장소를 넣으면 여기에 동선이 보여요.")}
            </Text>
          </View>
        )}
      </View>

      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: insets.bottom + 24 }}>
        {!!problem && (
          <View style={st.notice}>
            {!!region && <Text style={st.muted}>{problem}</Text>}
            <Pressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={st.retry}>
              <Text style={st.retryText}>다시 불러오기</Text>
            </Pressable>
          </View>
        )}
        {!waiting && far > 0 && (
          <Text style={[st.muted, st.notice]}>{`${far}곳은 멀리 있어 지도 밖에 있어요. 이름을 누르면 그곳으로 가요.`}</Text>
        )}
        {stops.map((s) => {
          const leg = legs.get(s.key);
          const on = !!s.query && !!where(s.query);
          return (
            <View key={s.key} onLayout={(e) => { rowTop.current[s.key] = e.nativeEvent.layout.y; }}>
              {leg !== undefined && (
                <View style={st.leg}>
                  <View style={st.legLine} />
                  <Text style={st.muted}>{kmText(leg)}</Text>
                </View>
              )}
              <View style={[st.row, selected === s.key && st.rowOn]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${s.name}, 지도에서 보기`}
                  accessibilityState={{ selected: selected === s.key, disabled: !on }}
                  disabled={!on}
                  onPress={() => select(s, "list")}
                  style={st.rowMain}
                >
                  <View style={!on && { opacity: 0.35 }}>
                    <Pin stop={s} selected={selected === s.key} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.name} numberOfLines={1}>{s.name}</Text>
                    <Text style={st.muted}>
                      {s.when}
                      {!s.query ? " · 장소 미정" : lost.includes(s) ? " · 지도에서 못 찾음" : ""}
                    </Text>
                  </View>
                </Pressable>
                {!!s.placeId && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${s.name} 장소 상세`}
                    onPress={() =>
                      router.push({
                        pathname: "/trip/[tripId]/place/[placeId]",
                        params: { tripId, placeId: s.placeId!, date: day.date, entryId: s.entryId },
                      })
                    }
                    style={st.arrow}
                  >
                    <Ionicons name="chevron-forward" size={18} color={ui.muted} />
                  </Pressable>
                )}
              </View>
            </View>
          );
        })}
        {!stops.length && <Text style={[st.body, { paddingVertical: 12 }]}>이날은 아직 일정이 없어요.</Text>}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 4, paddingBottom: 10 },
  arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  date: { fontSize: 19, lineHeight: 26, fontWeight: "700", color: ui.ink },
  body: { fontSize: 16, lineHeight: 22, color: ui.ink },
  muted: { fontSize: 16, lineHeight: 22, color: ui.muted },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  pin: {
    width: PIN,
    height: PIN,
    borderRadius: PIN / 2,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    backgroundColor: ui.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  // Already visited: quiet grey, so what is left of the day stands out.
  pinDone: { backgroundColor: "#D6D6D6" },
  pinOn: { backgroundColor: ui.lemon, borderColor: ui.ink, borderWidth: 2 },
  pinText: { fontSize: 16, lineHeight: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  whole: {
    position: "absolute",
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  wholeText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  notice: { paddingVertical: 8 },
  retry: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  retryText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  leg: { flexDirection: "row", alignItems: "center", gap: 25, paddingLeft: 21, minHeight: 28 },
  legLine: { width: 2, height: 28, backgroundColor: ui.line },
  row: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1.5, borderColor: "transparent" },
  rowOn: { backgroundColor: ui.lemon, borderColor: ui.ink },
  rowMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6, paddingLeft: 6, minHeight: 56 },
  name: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
});
