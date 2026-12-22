import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ui } from "./theme";
import type { ReadTip } from "./postReading";

// The 장소 · 살 것 · 꿀팁 lists of one read post, shared by the inbox and a trip's saved post.
export const tipWhere = (t: ReadTip, city: string) =>
  t.kind === "place" ? `${t.place} 메모에 넣어요` : t.kind === "prep" ? "출발 전에 챙길 것" : city ? `${city} 꿀팁` : "도시 꿀팁";

export function SectionTitle({ icon, title }: { icon: React.ComponentProps<typeof Ionicons>["name"]; title: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 }}>
      <View style={st.icon}>
        <Ionicons name={icon} size={18} color={ui.ink} />
      </View>
      <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>{title}</Text>
    </View>
  );
}

export function Row({
  first,
  on,
  onPress,
  onMore,
  title,
  sub,
  badge,
  right,
  wrap,
}: {
  first: boolean;
  on: boolean;
  onPress: () => void;
  onMore?: () => void;
  title: string;
  sub?: string;
  badge?: string;
  right?: string;
  wrap?: boolean;
}) {
  return (
    <View style={[st.row, !first && { borderTopWidth: 1, borderTopColor: ui.subtle }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        onPress={onPress}
        style={{ flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 11 }}
      >
        <View style={[st.box, on && st.boxOn]}>{on && <Ionicons name="checkmark" size={15} color={ui.lemon} />}</View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={wrap ? undefined : 2} style={{ fontSize: 17, color: on ? ui.ink : ui.muted, lineHeight: 23 }}>
            {title}
          </Text>
          {!!sub && (
            <Text numberOfLines={10} style={{ fontSize: 15, color: ui.muted, marginTop: 2, lineHeight: 21 }}>
              {sub}
            </Text>
          )}
        </View>
        {!!badge && (
          <View style={st.badge}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: ui.ink }}>{badge}</Text>
          </View>
        )}
        {!!right && (
          <Text numberOfLines={1} style={{ fontSize: 15, color: ui.muted, maxWidth: 110 }}>
            {right}
          </Text>
        )}
      </Pressable>
      {onMore && (
        <Pressable accessibilityRole="button" accessibilityLabel="고치기" onPress={onMore} hitSlop={8} style={{ paddingLeft: 10, paddingVertical: 12 }}>
          <Ionicons name="ellipsis-horizontal" size={20} color={ui.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function SheetLine({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54 }}>
      <Ionicons name={icon} size={22} color={ui.ink} />
      <Text style={{ fontSize: 17, color: ui.ink }}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  icon: { width: 30, height: 30, borderRadius: 9, backgroundColor: ui.lemon, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start" },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: "#8A8A8A", alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: ui.ink, borderColor: ui.ink },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: ui.lemon, borderWidth: 1.5, borderColor: ui.ink },
});
