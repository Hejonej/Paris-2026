import React from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ui } from "./theme";

// One line of "something to do here" above the list: icon, what, and the action in blue.
export function TaskRow({
  icon,
  text,
  action,
  label,
  onPress,
  onMore,
  detail,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
  action: string;
  label?: string;
  onPress: () => void;
  onMore?: () => void;
  // Shown dimmer on the right instead of an action (e.g. "살 것 11").
  detail?: string;
}) {
  // A to-do (action given) reads as a button: a white tile with an outlined pill. A plain link row
  // (no action, e.g. 더보기) stays a quiet list line.
  const todo = !!action;
  return (
    <View
      style={
        todo
          ? { flexDirection: "row", alignItems: "center", minHeight: 56, marginTop: 8, paddingLeft: 14, paddingRight: 8, borderRadius: 12, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }
          : { flexDirection: "row", alignItems: "center", minHeight: 52, borderBottomWidth: 1, borderColor: ui.line }
      }
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label || `${text} ${action}`}
        onPress={onPress}
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52 }}
      >
        <Ionicons name={icon} size={20} color={ui.ink} />
        <Text style={{ flex: 1, fontSize: 16, fontWeight: todo ? "700" : "600", color: ui.ink }} numberOfLines={1}>
          {text}
        </Text>
        {!!detail && <Text style={{ fontSize: 16, color: ui.muted }}>{detail}</Text>}
        {todo ? (
          <View style={{ minHeight: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: ui.line, justifyContent: "center" }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>{action}</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={16} color={ui.muted} />
        )}
      </Pressable>
      {onMore && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="가져온 게시물 전체 보기"
          onPress={onMore}
          style={{ minHeight: 44, justifyContent: "center", paddingLeft: 10, paddingRight: 4 }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>전체</Text>
        </Pressable>
      )}
    </View>
  );
}
