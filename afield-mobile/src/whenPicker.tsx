import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Entry, Trip } from "./data";
import { type WhenPick, readPick, toWhen } from "./moveDay";
import { placeText } from "./placeText";
import type { GoodSpot } from "./goodSpot";
import { Label } from "./ui";
import { ui } from "./theme";

/**
 * When a stop goes, without a clock: a part of the day, then its place in that day's order. Used
 * everywhere a stop is added or moved, so it is always the same two questions.
 */
export function WhenPicker({ trip, date, entry, pick, onPick, good, label = "하루 중 언제?" }: {
  trip: Trip;
  date: string;
  entry: Entry;
  pick: WhenPick;
  onPick: (pick: WhenPick) => void;
  /** The best spot of this day, marked in the list. */
  good?: GoodSpot;
  label?: string;
}) {
  const { choices, asked, taken, when, spots, spot } = readPick(trip, date, entry, pick);
  const best = good?.date === date && good.when === when ? good.spot.after : undefined;
  return (
    <View>
      <Label>{label}</Label>
      <View accessibilityRole="radiogroup" style={st.chips}>
        {choices.map((p) => {
          const on = p === when;
          return (
            <Pressable
              key={p}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={p}
              onPress={() => onPick({ when: p })}
              style={[st.chip, on && st.on]}
            >
              <Text style={[st.text, on && st.bold]}>{p}</Text>
            </Pressable>
          );
        })}
      </View>
      {!!taken && <Text style={st.muted}>{`이날 ${asked}에는 ‘${placeText(taken.name)}’이 있어서 ${toWhen(when)} 넣어요.`}</Text>}
      {spots.length > 1 ? (
        <>
          <Label>몇 번째로 갈까요?</Label>
          <View accessibilityRole="radiogroup" style={st.list}>
            {spots.map((s, i) => {
              const on = s === spot;
              return (
                <Pressable
                  key={s.after || "first"}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={[s.number, s.text].filter(Boolean).join(", ")}
                  onPress={() => onPick({ when, after: s.after })}
                  style={[st.row, i > 0 && st.line, on && { backgroundColor: ui.lemon }]}
                >
                  {!!s.number && <Text style={[st.number, on && st.bold]}>{s.number}</Text>}
                  <Text numberOfLines={2} style={[st.text, { flex: 1 }, on && st.bold]}>{s.text}</Text>
                  {s.after === best && spots.length > 1 && <Text style={st.good}>추천</Text>}
                  <Text style={[st.text, st.bold, { width: 18 }]}>{on ? "✓" : ""}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        !!spot?.text && <Text style={st.muted}>{`${[spot.number, spot.text].filter(Boolean).join(" · ")}에 가요.`}</Text>
      )}
      {best !== undefined && spot?.after === best && !!good?.reasons.length && (
        <View style={{ marginTop: -8, marginBottom: 14 }}>
          {good.reasons.map((r) => (
            <Text key={r} style={[st.muted, { marginBottom: 0 }]}>{r.startsWith("영업") ? `${r} · Google Maps` : r}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  chip: {
    minHeight: 44, justifyContent: "center", paddingHorizontal: 16,
    borderRadius: 10, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface,
  },
  on: { borderColor: ui.ink, backgroundColor: ui.lemon },
  text: { fontSize: 16, lineHeight: 22, fontWeight: "500", color: ui.ink },
  bold: { fontWeight: "700" },
  muted: { fontSize: 16, lineHeight: 23, color: ui.muted, marginBottom: 14 },
  good: { fontSize: 16, lineHeight: 22, color: ui.lemonInk },
  list: { borderWidth: 1, borderColor: ui.line, borderRadius: 12, overflow: "hidden", marginBottom: 18 },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderColor: ui.line },
  number: { fontSize: 16, lineHeight: 22, fontWeight: "500", color: ui.ink, minWidth: 48 },
});
