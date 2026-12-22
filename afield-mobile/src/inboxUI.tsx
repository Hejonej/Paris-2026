import React from "react";
import { Pressable, Text, View } from "react-native";
import { ui } from "./theme";
import { platformLabel } from "./capture";
import type { InboxItem, ItemStatus } from "./inbox";

export function Chip({
  label,
  selected,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={{
        minHeight: 36,
        paddingHorizontal: 12,
        justifyContent: "center",
        borderRadius: 6,
        borderWidth: 1,
        borderColor: selected ? ui.ink : ui.line,
        backgroundColor: selected ? ui.lemon : ui.surface,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: selected ? "700" : "400", color: ui.ink }}>{label}</Text>
    </Pressable>
  );
}
export function Segments<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", backgroundColor: ui.subtle, borderRadius: 8, padding: 2, marginBottom: 12 }}
    >
      {options.map((o) => (
        <Pressable
          key={o.id}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === o.id }}
          onPress={() => onChange(o.id)}
          style={{
            flex: 1,
            minHeight: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 6,
            backgroundColor: value === o.id ? ui.surface : "transparent",
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: value === o.id ? "600" : "400", color: ui.ink }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export const statusLabel: Record<ItemStatus, string> = {
  to_review: "확인할 장소",
  needs_screenshot: "스크린샷 필요",
  done: "정리 완료",
};
const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
// One dense row per shared post: platform · time, title, and what is left to do.
export function ItemRow({
  item,
  pending,
  status,
  onPress,
}: {
  item: InboxItem;
  pending: number;
  status: ItemStatus;
  onPress: () => void;
}) {
  const right =
    status === "to_review"
      ? `${pending}곳 확인`
      : status === "needs_screenshot"
        ? "스크린샷 추가"
        : [
            `${item.decisions.filter((d) => d.target !== "rejected").length}곳 저장`,
            item.shopped?.length ? `쇼핑템 ${item.shopped.length}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${platformLabel(item.post.platform)} ${item.post.name}, ${right}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: ui.line,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: ui.muted }}>
          {platformLabel(item.post.platform)} · {when(item.receivedAt)}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 16, color: ui.ink, marginTop: 2 }}>
          {item.post.name}
        </Text>
      </View>
      <Text
        style={{
          fontSize: 16,
          fontWeight: "600",
          color: status === "to_review" ? ui.blue : status === "needs_screenshot" ? ui.ink : ui.muted,
        }}
      >
        {right}
      </Text>
    </Pressable>
  );
}
