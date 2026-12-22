import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { isConfirmed } from "./addressCheck";
import { placeText } from "./placeText";
import { ui } from "./theme";
import type { ImportedPlace } from "./data";

/** "주소 확인 7 / 20" with a bar. */
export function AddressBar({ done, total, right }: { done: number; total: number; right?: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <View style={st.head}>
        <Text style={st.count}>
          {total > 0 && done === total ? `${total}곳 모두 주소 확인했어요` : `주소 확인 ${done} / ${total}`}
        </Text>
        {right}
      </View>
      <View style={st.track}>
        <View style={[st.fill, { width: `${total ? Math.round((done / total) * 100) : 0}%` }]} />
      </View>
    </View>
  );
}

/** Every place of the post in its own order: a black tick once confirmed, an empty circle until then. */
export function AddressRows({
  places,
  current,
  onPress,
}: {
  places: ImportedPlace[];
  current?: string;
  onPress: (placeId: string) => void;
}) {
  return (
    <View>
      {places.map((p) => {
        const done = isConfirmed(p);
        const here = p.id === current;
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={`${placeText(p.name)} ${done ? "주소 확인됨" : "주소 확인하기"}`}
            accessibilityState={{ selected: here }}
            onPress={() => onPress(p.id)}
            style={[st.row, here && st.here]}
          >
            <Ionicons name={done ? "checkmark-circle" : "ellipse-outline"} size={26} color={done ? ui.ink : "#8A8A8A"} />
            <View style={{ flex: 1 }}>
              <Text style={st.name}>{placeText(p.name)}</Text>
              <Text numberOfLines={2} style={st.detail}>
                {done ? p.address || p.query : here ? "지금 확인 중" : "아직 확인 전"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={ui.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 32 },
  count: { fontSize: 17, fontWeight: "700", color: ui.ink },
  track: { height: 6, borderRadius: 3, backgroundColor: ui.line, marginTop: 6, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: ui.ink },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: ui.line },
  here: { backgroundColor: ui.lemon },
  name: { fontSize: 17, lineHeight: 23, fontWeight: "600", color: ui.ink },
  detail: { fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 },
});
