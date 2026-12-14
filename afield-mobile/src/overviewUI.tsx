// "여행 한눈에" on the chapter home: cities top to bottom, the moves between them, and the
// flights and stays still missing. Tapping a gap opens just that part of the trip conditions.
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { nightKey, tripOverview, type CityRow, type MoveRow } from "./overview";
import { useTrips } from "./store";
import { ui } from "./theme";
import type { Trip } from "./data";

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const range = (a: string, b: string) => (a.slice(0, 7) === b.slice(0, 7) ? `${md(a)}–${Number(b.slice(8, 10))}` : `${md(a)}–${md(b)}`);

export function TripOverview({ trip }: { trip: Trip }) {
  const router = useRouter();
  const store = useTrips();
  const [error, setError] = useState("");
  const { rows, gaps } = tripOverview(trip);
  if (!rows.length) return null;
  // `date`: the city whose stay to open right away (its first day).
  const open = (focus: "stays" | "flights", date?: string) =>
    router.push({ pathname: "/trip/[tripId]/plan", params: { tripId: trip.id, focus, ...(date ? { date } : {}) } });
  const skip = (key: string) => {
    const r = store.toggleSkip(trip.id, key);
    setError(r.ok ? "" : r.message);
  };

  const move = (r: MoveRow) => {
    const where = r.to ? `→ ${r.to}` : `${r.from} → 집으로`;
    if (r.flight) {
      const f = r.flight;
      const time = f.departTime || f.time;
      return (
        <Pressable key={r.key} accessibilityRole="button" onPress={() => open("flights")} style={styles.move}>
          <Text style={styles.plane}>✈</Text>
          <Text style={styles.moveText}>
            {md(f.departDate || f.date)}
            {time ? ` ${time}` : ""} {where}
            {f.number ? ` · ${f.number}` : ""}
          </Text>
        </Pressable>
      );
    }
    if (r.skipped)
      return (
        <View key={r.key} style={styles.move}>
          <Text style={styles.plane}>→</Text>
          <Text style={[styles.moveText, styles.muted]}>
            {md(r.date)} {where} · 비행기 없이 이동{" "}
            <Text accessibilityRole="button" onPress={() => skip(r.key)} style={styles.link}>
              되돌리기
            </Text>
          </Text>
        </View>
      );
    return (
      <View key={r.key} style={styles.move}>
        <Text style={styles.plane}>✈</Text>
        <Text style={[styles.moveText, styles.muted]}>
          {md(r.date)} {where} ·{" "}
          <Text accessibilityRole="button" accessibilityLabel={`${md(r.date)} ${where} 항공편 추가`} onPress={() => open("flights")} style={styles.link}>
            ＋ 항공편
          </Text>
          {"  "}
          <Text accessibilityRole="button" onPress={() => skip(r.key)} style={styles.quiet}>
            비행기 아님
          </Text>
        </Text>
      </View>
    );
  };

  const city = (r: CityRow) => {
    const n = r.nights.length;
    return (
      <View key={r.key} style={styles.city}>
        <View style={styles.dot} />
        <Text style={styles.cityName}>
          {r.segment.city}
          <Text style={styles.cityMeta}>
            {"  "}
            {range(r.segment.start, r.segment.end)}
            {n ? ` · ${n}박` : ""}
          </Text>
        </Text>
        {r.stays.map((s) => (
          <Text key={s.id} style={styles.stay} numberOfLines={1} onPress={() => open("stays")}>
            {s.name || s.query || "이름 없는 숙소"}
          </Text>
        ))}
        {!!r.missingNights.length && (
          <Text style={styles.stay}>
            <Text accessibilityRole="button" onPress={() => open("stays", r.segment.start)} style={styles.missing}>
              ● {r.stays.length || r.missingNights.length < n ? `${r.missingNights.map(md).join(", ")} 밤 숙소 없음` : "숙소 없음"}
            </Text>
            {r.missingNights.length === 1 && (
              <Text accessibilityRole="button" onPress={() => skip(nightKey(r.missingNights[0]))} style={styles.quiet}>
                {"  "}숙소 없이 지내요
              </Text>
            )}
          </Text>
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

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>여행 한눈에</Text>
        <Text style={gaps ? styles.badge : styles.done}>{gaps ? `빈칸 ${gaps}개` : "다 채웠어요"}</Text>
      </View>
      <View style={styles.line}>
        <View style={styles.rail} />
        {rows.map((r) => (r.kind === "move" ? move(r) : city(r)))}
      </View>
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
  badge: { fontSize: 12, fontWeight: "600", color: ui.danger, backgroundColor: ui.dangerSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, overflow: "hidden" },
  done: { fontSize: 12, fontWeight: "600", color: ui.muted },
  line: { paddingLeft: 22, position: "relative" },
  rail: { position: "absolute", left: 6, top: 10, bottom: 10, width: 2, backgroundColor: ui.line },
  move: { minHeight: 36, justifyContent: "center", paddingVertical: 6 },
  plane: { position: "absolute", left: -23, fontSize: 12, color: ui.muted, backgroundColor: ui.bg, width: 14, textAlign: "center" },
  moveText: { fontSize: 14, lineHeight: 20, color: ui.ink },
  city: { paddingVertical: 8 },
  dot: { position: "absolute", left: -21, top: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: ui.ink },
  cityName: { fontSize: 16, fontWeight: "700", color: ui.ink, lineHeight: 24 },
  cityMeta: { fontSize: 13, fontWeight: "400", color: ui.muted },
  stay: { fontSize: 14, lineHeight: 22, color: ui.ink },
  missing: { color: ui.danger, fontWeight: "600" },
  muted: { color: ui.muted },
  link: { color: ui.blue, fontWeight: "600" },
  quiet: { color: ui.muted, fontSize: 13, textDecorationLine: "underline" },
});
