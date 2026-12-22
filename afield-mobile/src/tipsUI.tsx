import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ui } from "./theme";
import { Sheet } from "./sheet";
import { useOptionalInbox } from "./inboxStore";
import { tipList } from "./postReading";
import { dayTips } from "./tips";
import { cityName } from "./segments";
import { localToday } from "./planner";
import type { SavedTip } from "./postReading";
import type { Trip } from "./data";

export function TipList({ tips }: { tips: SavedTip[] }) {
  return (
    <View>
      {tips.map((t, i) => (
        <View key={t.id} style={{ flexDirection: "row", gap: 10, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: ui.subtle }}>
          <Ionicons name="bulb-outline" size={20} color={ui.ink} style={{ marginTop: 1 }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, color: ui.ink, lineHeight: 24 }}>{t.text}</Text>
            {!!t.place && <Text style={{ fontSize: 15, color: ui.muted, marginTop: 2 }}>{t.place}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

// Top of a day in the 일정 tab: the arrival day shows the first tip in full; other days in that
// city show a small "꿀팁 N". Both open every tip for the city.
export function DayTips({ trip, date }: { trip: Trip; date: string }) {
  const inbox = useOptionalInbox();
  const [open, setOpen] = useState<{ city: string; tips: SavedTip[] } | null>(null);
  if (!inbox) return null;
  const groups = dayTips(tipList(inbox.state), trip, date, localToday());
  if (!groups.length) return null;
  return (
    <View style={{ gap: 8, marginTop: 10, marginBottom: 12 }}>
      {groups.map((g) =>
        g.arrival ? (
          <Pressable
            key={g.city}
            accessibilityRole="button"
            accessibilityLabel={`${cityName(g.city)} 꿀팁 ${g.tips.length}개`}
            onPress={() => setOpen(g)}
            style={{ flexDirection: "row", gap: 10, padding: 14, borderRadius: 14, backgroundColor: ui.lemon }}
          >
            <Ionicons name="bulb-outline" size={20} color={ui.ink} style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>
                {cityName(g.city)} 도착 · 꿀팁{g.tips.length > 1 ? ` ${g.tips.length}개` : ""}
              </Text>
              <Text numberOfLines={2} style={{ fontSize: 16, color: ui.ink, lineHeight: 22, marginTop: 2 }}>
                {g.tips[0].text}
              </Text>
            </View>
            {g.tips.length > 1 && <Ionicons name="chevron-forward" size={18} color={ui.ink} style={{ alignSelf: "center" }} />}
          </Pressable>
        ) : (
          <Pressable
            key={g.city}
            accessibilityRole="button"
            onPress={() => setOpen(g)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 34, paddingHorizontal: 12, borderRadius: 99, backgroundColor: ui.lemon }}
          >
            <Ionicons name="bulb-outline" size={16} color={ui.ink} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: ui.ink }}>
              {cityName(g.city)} 꿀팁 {g.tips.length}
            </Text>
          </Pressable>
        ),
      )}
      <Sheet visible={!!open} title={open ? `${cityName(open.city)} 꿀팁` : ""} onClose={() => setOpen(null)}>
        {open && <TipList tips={open.tips} />}
      </Sheet>
    </View>
  );
}
