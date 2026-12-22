// "여행 한눈에" on the chapter home: cities top to bottom, the moves between them, and the
// flights and stays still missing. Tapping a gap opens just that part of the trip conditions.
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { GROUND_MODES, nightKey, tripOverview, type CityRow, type GroundMode, type MoveRow } from "./overview";
import { Ionicons } from "@expo/vector-icons";
import { useTrips } from "./store";
import { cityName as displayCity } from "./segments";
import { ui } from "./theme";
import type { Trip } from "./data";

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const range = (a: string, b: string) => (a.slice(0, 7) === b.slice(0, 7) ? `${md(a)}–${Number(b.slice(8, 10))}` : `${md(a)}–${md(b)}`);

// `today` (travelling): only the city the traveler is in and the next move show, the rest folds
// behind "전체 경로 보기".
export function TripOverview({ trip, today }: { trip: Trip; today?: string }) {
  const router = useRouter();
  const store = useTrips();
  const [error, setError] = useState("");
  // The move whose "how do I get there" choices are open.
  const [choosing, setChoosing] = useState("");
  const [all, setAll] = useState(false);
  const { rows, gaps } = tripOverview(trip);
  if (!rows.length) return null;
  // `date`: the city whose stay to open right away (its first day).
  const open = (focus: "stays" | "flights", date?: string) =>
    router.push({ pathname: "/trip/[tripId]/plan", params: { tripId: trip.id, focus, ...(date ? { date } : {}) } });
  const skip = (key: string) => {
    const r = store.toggleSkip(trip.id, key);
    setError(r.ok ? "" : r.message);
  };

  const cityName = displayCity;
  // The first empty slot, top to bottom: the 빈칸 badge walks through them one by one.
  const firstGap = rows.find((r) => (r.kind === "move" ? !r.flight && !r.skipped : r.missingNights.length > 0));
  const fillNext = () => {
    if (!firstGap) return;
    if (firstGap.kind === "move") open("flights");
    else open("stays", firstGap.segment.start);
  };
  // An empty slot: a small chip that reads as "tap to add", with the quiet opt-out beside it.
  const chip = (key: string, label: string, onPress: () => void, a11y: string, optOut?: { text: string; onPress: () => void }) => (
    <View key={key} style={styles.chips}>
      <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} hitSlop={6} style={styles.chip}>
        <Text style={styles.chipText}>{`＋ ${label}`}</Text>
      </Pressable>
      {optOut && (
        <Pressable accessibilityRole="button" onPress={optOut.onPress} hitSlop={8} style={styles.optOut}>
          <Text style={styles.optOutText}>{optOut.text}</Text>
        </Pressable>
      )}
    </View>
  );
  // A filled slot: what it is, and a › to say it can be changed.
  const filledRow = (key: string, text: string, onPress: () => void, a11y: string) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={styles.filled}>
      <Text style={styles.filledText} numberOfLines={1}>{text}</Text>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );

  // The marker on the rail says how a move goes and whether that is settled:
  // filled = decided (plane, train, bus…), hollow dashed = still open.
  const ICON: Record<GroundMode | "flight", keyof typeof Ionicons.glyphMap> = {
    flight: "airplane",
    train: "train",
    bus: "bus",
    car: "car",
    ferry: "boat",
  };
  const marker = (kind: GroundMode | "flight" | undefined) => (
    <View style={[styles.marker, kind ? styles.markerDone : styles.markerOpen]}>
      <Ionicons name={kind ? ICON[kind] : "ellipsis-horizontal"} size={12} color={kind ? "#fff" : ui.muted} />
    </View>
  );
  const move = (r: MoveRow) => {
    const where = r.to ? `→ ${cityName(r.to)}` : `${cityName(r.from || "")} → 집으로`;
    const label = `${md(r.date)} ${where}`;
    if (r.flight) {
      const f = r.flight;
      const time = f.departTime || f.time;
      return (
        <View key={r.key} style={styles.move}>
          {marker("flight")}
          {filledRow(r.key + ":f", `${md(f.departDate || f.date)}${time ? ` ${time}` : ""} ${where}${f.number ? ` · ${f.number}` : ""}`, () => open("flights"), `${label} 항공편 수정`)}
        </View>
      );
    }
    const modeLabel = r.mode ? GROUND_MODES.find((m) => m.id === r.mode)!.label : r.skipped ? "비행기 없이" : "";
    const picking = choosing === r.key;
    return (
      <View key={r.key} style={styles.move}>
        {marker(r.mode)}
        {modeLabel && !picking ? (
          filledRow(r.key + ":m", `${label} · ${modeLabel}`, () => setChoosing(r.key), `${label} 이동 방법 바꾸기`)
        ) : (
          <View style={styles.moveLine}>
            <Text style={[styles.moveText, { flexShrink: 1 }]} numberOfLines={1}>
              {label}
              <Text style={styles.muted}>{"  이동 방법?"}</Text>
            </Text>
          </View>
        )}
        {(!modeLabel || picking) && (
          <View style={styles.chips}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${label} 항공편 추가`} onPress={() => open("flights")} style={styles.chip}>
              <Text style={styles.chipText}>＋ 항공편</Text>
            </Pressable>
            {GROUND_MODES.map((m) => (
              <Pressable
                key={m.id}
                accessibilityRole="button"
                accessibilityLabel={`${label} ${m.label}로 이동`}
                accessibilityState={{ selected: r.mode === m.id }}
                onPress={() => {
                  const res = store.setMoveMode(trip.id, r.key, m.id);
                  setError(res.ok ? "" : res.message);
                  setChoosing("");
                }}
                style={[styles.modeChip, r.mode === m.id && styles.modeChipOn]}
              >
                <Text style={[styles.modeChipText, r.mode === m.id && { fontWeight: "700" }]}>{m.label}</Text>
              </Pressable>
            ))}
            {picking && (
              <Pressable accessibilityRole="button" onPress={() => { store.setMoveMode(trip.id, r.key, undefined); setChoosing(""); }} style={styles.optOut}>
                <Text style={styles.optOutText}>미정으로</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    );
  };

  const city = (r: CityRow) => {
    const n = r.nights.length;
    const partial = r.stays.length > 0 || r.missingNights.length < n;
    return (
      <View key={r.key} style={styles.city}>
        <View style={styles.dot} />
        <Text style={styles.cityName}>
          {cityName(r.segment.city)}
          <Text style={styles.cityMeta}>
            {"  "}
            {range(r.segment.start, r.segment.end)}
            {n ? ` · ${n}박` : ""}
          </Text>
        </Text>
        {r.stays.map((s) =>
          filledRow(s.id, `숙소 · ${s.name || s.query || "이름 없는 숙소"}`, () => open("stays", r.segment.start), `${s.name || "숙소"} 수정`),
        )}
        {!!r.missingNights.length &&
          chip(
            r.key + ":stay",
            partial ? `${r.missingNights.map(md).join(", ")} 밤 숙소` : "숙소 추가",
            () => open("stays", r.segment.start),
            `${cityName(r.segment.city)} 숙소 추가`,
            r.missingNights.length === 1 ? { text: "숙소 없이", onPress: () => skip(nightKey(r.missingNights[0])) } : undefined,
          )}
        {r.skippedNights.map((night) => (
          <Text key={night} style={[styles.stay, styles.muted]}>
            {md(night)} 밤 숙소 없이{" "}
            <Text accessibilityRole="button" onPress={() => skip(nightKey(night))} style={styles.link}>
              되돌리기
            </Text>
          </Text>
        ))}
      </View>
    );
  };

  // Travelling: the city row of today (the later one on a travel day) and the first move after it.
  const here = today
    ? [...rows].reverse().find((r) => r.kind === "city" && r.segment.start <= today && today <= r.segment.end)
    : undefined;
  const nextMove = here ? rows.slice(rows.indexOf(here) + 1).find((r) => r.kind === "move") : undefined;
  const shown = all || !here ? rows : [here, ...(nextMove ? [nextMove] : [])];
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>{here ? "경로" : "여행 한눈에"}</Text>
        {gaps ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`빈칸 ${gaps}개 차례로 채우기`} onPress={fillNext} hitSlop={8}>
            <Text style={styles.badge}>{`빈칸 ${gaps}개 · 채우기 ›`}</Text>
          </Pressable>
        ) : (
          <Text style={styles.done}>다 채웠어요</Text>
        )}
      </View>
      <View style={styles.line}>
        <View style={styles.rail} />
        {shown.map((r) => (r.kind === "move" ? move(r) : city(r)))}
      </View>
      {shown.length < rows.length || all ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: all }}
          onPress={() => setAll(!all)}
          style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 }}
        >
          <Text style={styles.link}>{all ? "접기" : `전체 경로 보기 · 도시 ${rows.filter((r) => r.kind === "city").length}곳`}</Text>
          <Ionicons name={all ? "chevron-up" : "chevron-down"} size={14} color={ui.blue} />
        </Pressable>
      ) : null}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginTop: 8 }}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 20, paddingBottom: 8, borderBottomWidth: 1, borderColor: ui.line },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  title: { fontSize: 17, fontWeight: "700", color: ui.ink },
  badge: { fontSize: 16, fontWeight: "600", color: ui.danger, backgroundColor: ui.dangerSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, overflow: "hidden" },
  done: { fontSize: 16, fontWeight: "600", color: ui.muted },
  line: { paddingLeft: 22, position: "relative" },
  rail: { position: "absolute", left: 6, top: 10, bottom: 10, width: 2, backgroundColor: ui.line },
  move: { minHeight: 36, justifyContent: "center", paddingVertical: 6 },
  moveText: { fontSize: 16, lineHeight: 22, color: ui.ink },
  city: { paddingVertical: 8 },
  dot: { position: "absolute", left: -21, top: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: ui.ink },
  cityName: { fontSize: 16, fontWeight: "700", color: ui.ink, lineHeight: 24 },
  cityMeta: { fontSize: 16, fontWeight: "400", color: ui.muted },
  stay: { fontSize: 16, lineHeight: 22, color: ui.ink },
  moveLine: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36 },
  marker: { position: "absolute", left: -27, top: 7, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  markerDone: { backgroundColor: ui.ink },
  markerOpen: { backgroundColor: ui.bg, borderWidth: 1.5, borderStyle: "dashed", borderColor: "#9A9A9A" },
  modeChip: { height: 30, justifyContent: "center", paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
  modeChipOn: { backgroundColor: ui.lemon, borderColor: ui.ink },
  modeChipText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 2 },
  chip: { height: 30, justifyContent: "center", paddingHorizontal: 12, borderRadius: 15, backgroundColor: ui.subtle },
  chipText: { fontSize: 16, fontWeight: "700", color: ui.blue },
  optOut: { height: 30, justifyContent: "center" },
  optOutText: { fontSize: 16, color: ui.muted },
  filled: { flexDirection: "row", alignItems: "center", minHeight: 36, gap: 8 },
  filledText: { flex: 1, fontSize: 16, lineHeight: 22, color: ui.ink },
  chevron: { fontSize: 18, color: ui.muted },
  muted: { color: ui.muted },
  link: { color: ui.blue, fontWeight: "600" },
  quiet: { color: ui.muted, fontSize: 16, textDecorationLine: "underline" },
});
