// A 못 간 곳 on the schedule: quiet, never like a stop that is still ahead or one that was visited.
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { placeText } from "./placeText";
import { Sheet } from "./sheet";
import type { SkippedStop } from "./skipped";
import { ui } from "./theme";

export function MissedRow({ stop, when, onOpen, onMenu, rail }: {
  stop: SkippedStop;
  when: string;
  onOpen?: () => void;
  onMenu: () => void;
  rail: React.ReactNode;
}) {
  const name = placeText(stop.entry.name);
  return (
    <View style={st.row}>
      {rail}
      <View style={st.markerCell}>
        <View style={st.marker}>
          <Ionicons name="close" size={18} color={ui.muted} />
        </View>
      </View>
      <Pressable
        accessibilityRole={onOpen ? "button" : undefined}
        accessibilityLabel={`못 간 곳, ${when} ${name}`}
        disabled={!onOpen}
        onPress={onOpen}
        style={st.text}
      >
        <Text style={st.name}>{name}</Text>
        <Text style={st.label}>못 간 곳 · {when}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`${name} 못 간 곳 메뉴`} onPress={onMenu} style={st.menu}>
        <Ionicons name="ellipsis-horizontal" size={20} color={ui.muted} />
      </Pressable>
    </View>
  );
}

export function MissedMenu({ stop, onClose, onBack, onVisited, onWish, onRemove }: {
  stop: SkippedStop | null;
  onClose: () => void;
  onBack: (s: SkippedStop) => void;
  onVisited: (s: SkippedStop) => void;
  onWish: (s: SkippedStop) => void;
  onRemove: (s: SkippedStop) => void;
}) {
  const rows: [React.ComponentProps<typeof Ionicons>["name"], string, (s: SkippedStop) => void][] = [
    ["arrow-undo-outline", "일정에 다시 넣기", onBack],
    ["checkmark", "다녀온 곳으로 바꾸기", onVisited],
    ["bookmark-outline", "가고 싶은 곳으로 보내기", onWish],
    ["trash-outline", "못 간 곳에서 지우기", onRemove],
  ];
  return (
    <Sheet visible={!!stop} title={stop ? placeText(stop.entry.name) : ""} onClose={onClose}>
      {rows.map(([icon, label, go]) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          onPress={() => {
            onClose();
            if (stop) go(stop);
          }}
          style={st.menuRow}
        >
          <Ionicons name={icon} size={20} color={ui.ink} />
          <Text style={st.menuText}>{label}</Text>
        </Pressable>
      ))}
    </Sheet>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  markerCell: { width: 48, alignItems: "center" },
  marker: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.bg, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" },
  name: { fontSize: 18, lineHeight: 24, color: ui.muted },
  label: { fontSize: 16, lineHeight: 22, color: ui.muted },
  menu: { width: 40, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, borderBottomWidth: 1, borderBottomColor: ui.line },
  menuText: { fontSize: 16, color: ui.ink, flex: 1 },
});
