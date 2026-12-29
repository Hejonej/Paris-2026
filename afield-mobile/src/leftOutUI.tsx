import React, { useState } from "react";
import { openMap } from "./openMap";
import { mapSearchUrl } from "./routing";
import { tripCities } from "./segments";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Trip } from "./data";
import { groupLeftOut, LEFT_TEXT, type LeftOut } from "./leftOut";
import { readyPlaces } from "./planner";
import { placeText } from "./placeText";
import { ui } from "./theme";

/** Places a plan left out, grouped by reason. One group open at a time. */
export function LeftOutList({
  trip,
  items,
  title,
  onTighter,
  onMapError,
}: {
  trip: Trip;
  items: LeftOut[];
  title: string;
  onTighter: () => void;
  onMapError?: () => void;
}) {
  const [open, setOpen] = useState("");
  const places = new Map(readyPlaces(trip).map((p) => [p.id, p]));
  const must = new Set(trip.planning?.mustIds || []);
  return (
    <View style={{ marginBottom: 20 }}>
      <Text style={{ fontSize: 20, lineHeight: 28, fontWeight: "700", color: ui.ink }}>{title}</Text>
      <Text style={{ fontSize: 16, lineHeight: 23, color: ui.muted, marginTop: 2, marginBottom: 8 }}>{`빠진 ${items.length}곳의 이유`}</Text>
      {groupLeftOut(items).map((g) => (
        <View key={g.code} style={{ borderBottomWidth: 1, borderColor: ui.line }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${LEFT_TEXT[g.code].label} ${g.items.length}곳`}
            accessibilityState={{ expanded: open === g.code }}
            onPress={() => setOpen(open === g.code ? "" : g.code)}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56 }}
          >
            <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: ui.ink }}>{LEFT_TEXT[g.code].label}</Text>
            <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>{`${g.items.length}곳`}</Text>
            <Ionicons name={open === g.code ? "chevron-up" : "chevron-down"} size={18} color={ui.muted} />
          </Pressable>
          {open === g.code &&
            g.items.map((i) => {
              const p = places.get(i.id);
              if (!p) return null;
              return (
                <Pressable
                  key={i.id}
                  accessibilityRole="link"
                  accessibilityLabel={`${placeText(p.name)} 지도에서 영업시간 보기`}
                  onPress={() =>
                    openMap(
                      mapSearchUrl(p.name, [p.name, p.query].filter(Boolean).join(", "), tripCities(trip)),
                    ).catch(() => onMapError?.())
                  }
                  style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingLeft: 14 }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, lineHeight: 23, fontWeight: "600", color: ui.ink }}>
                      {placeText(p.name)}
                      {must.has(i.id) ? " · 꼭 가기" : ""}
                    </Text>
                    <Text style={{ fontSize: 16, lineHeight: 23, color: ui.muted }}>{i.reason}</Text>
                  </View>
                  <Ionicons name="map-outline" size={20} color={ui.ink} />
                </Pressable>
              );
            })}
        </View>
      ))}
      <Text style={{ fontSize: 16, lineHeight: 23, color: ui.muted, marginTop: 12 }}>
        장소를 누르면 지도에서 영업시간을 볼 수 있어요.
        {items.some((i) => i.reason.includes("이동 약 ")) ? " ‘약’이 붙은 이동 시간은 거리로 어림한 값이에요." : ""}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onTighter}
        style={{ minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: ui.ink, alignItems: "center", justifyContent: "center", marginTop: 14 }}
      >
        <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink }}>더 촘촘하게 다시 짜기</Text>
      </Pressable>
    </View>
  );
}
