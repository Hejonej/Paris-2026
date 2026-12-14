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

  const cityName = (c: string) => (/^[a-z]/.test(c) ? c.charAt(0).toUpperCase() + c.slice(1) : c);
  // The first empty slot, top to bottom: the 빈칸 badge walks through them one by one.
  const firstGap = rows.find((r) => (r.kind === "move" ? !r.flight && !r.skipped : r.missingNights.length > 0));
  const fillNext = () => {
    if (!firstGap) return;
    if (firstGap.kind === "move") open("flights");
    else open("stays", firstGap.segment.start);
  };
  // An empty slot: a dashed row that reads as "tap to add", with the quiet opt-out on the right.
  const addRow = (key: string, label: string, detail: string, onPress: () => void, a11y: string, optOut?: { text: string; onPress: () => void }) => (
    <View key={key} style={styles.addWrap}>
      <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={styles.add}>
        <Text style={styles.addText} numberOfLines={1}>
          {`＋ ${label}`}
          {!!detail && <Text style={styles.addDetail}>{`  ${detail}`}</Text>}
        </Text>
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

  const move = (r: MoveRow) => {
    const where = r.to ? `→ ${cityName(r.to)}` : `${cityName(r.from || "")} → 집으로`;
    if (r.flight) {
      const f = r.flight;
      const time = f.departTime || f.time;
      return (
        <View key={r.key} style={styles.move}>
          <Text style={styles.plane}>✈</Text>
          {filledRow(r.key + ":f", `${md(f.departDate || f.date)}${time ? ` ${time}` : ""} ${where}${f.number ? ` · ${f.number}` : ""}`, () => open("flights"), `${md(r.date)} ${where} 항공편 수정`)}
        </View>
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
        {addRow(r.key + ":add", "항공편 추가", `${md(r.date)} ${where}`, () => open("flights"), `${md(r.date)} ${where} 항공편 추가`, {
          text: "비행기 아님",
          onPress: () => skip(r.key),
        })}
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
          addRow(
            r.key + ":stay",
            partial ? `${r.missingNights.map(md).join(", ")} 밤 숙소 추가` : "숙소 추가",
            partial ? "" : `${range(r.segment.start, r.segment.end)} ${r.missingNights.length}박`,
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

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>여행 한눈에</Text>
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
  badge: { fontSize: 13, fontWeight: "600", color: ui.danger, backgroundColor: ui.dangerSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, overflow: "hidden" },
  done: { fontSize: 13, fontWeight: "600", color: ui.muted },
  line: { paddingLeft: 22, position: "relative" },
  rail: { position: "absolute", left: 6, top: 10, bottom: 10, width: 2, backgroundColor: ui.line },
  move: { minHeight: 36, justifyContent: "center", paddingVertical: 6 },
  plane: { position: "absolute", left: -23, top: 16, fontSize: 13, color: ui.muted, backgroundColor: ui.bg, width: 14, textAlign: "center" },
  moveText: { fontSize: 14, lineHeight: 20, color: ui.ink },
  city: { paddingVertical: 8 },
  dot: { position: "absolute", left: -21, top: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: ui.ink },
  cityName: { fontSize: 16, fontWeight: "700", color: ui.ink, lineHeight: 24 },
  cityMeta: { fontSize: 13, fontWeight: "400", color: ui.muted },
  stay: { fontSize: 14, lineHeight: 22, color: ui.ink },
  addWrap: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  add: { flex: 1, minHeight: 40, justifyContent: "center", paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", borderColor: "#B8B8B8", backgroundColor: ui.surface },
  addText: { fontSize: 14, fontWeight: "600", color: ui.blue },
  addDetail: { fontSize: 13, fontWeight: "400", color: ui.muted },
  optOut: { minHeight: 40, justifyContent: "center" },
  optOutText: { fontSize: 13, color: ui.muted },
  filled: { flexDirection: "row", alignItems: "center", minHeight: 36, gap: 8 },
  filledText: { flex: 1, fontSize: 14, lineHeight: 20, color: ui.ink },
  chevron: { fontSize: 18, color: ui.muted },
  muted: { color: ui.muted },
  link: { color: ui.blue, fontWeight: "600" },
  quiet: { color: ui.muted, fontSize: 13, textDecorationLine: "underline" },
});
