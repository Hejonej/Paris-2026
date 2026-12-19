// "또 가고 싶어요 ♥" on places already visited: the place comes back as a must-go for the next AI plan.
import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTrips } from "./store";
import { placeText } from "./placeText";
import { ui } from "./theme";
import type { Entry, Trip } from "./data";

const WHEN = ["언제든", "아침 커피로", "점심에", "저녁에"];

export function RevisitButton({ trip, placeId, name }: { trip: Trip; placeId: string; name: string }) {
  const store = useTrips();
  const origin = trip.importedPlaces?.find((p) => p.id === placeId)?.revisitOf || placeId;
  const open = trip.importedPlaces?.find(
    (p) =>
      p.revisitOf === origin &&
      trip.candidates.includes(p.id) &&
      !trip.days.some((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === p.id)),
  );
  const [message, setMessage] = useState("");
  const when = open?.note?.match(/^또 가고 싶어요(?: · (.+))?/)?.[1] || "언제든";
  return (
    <View style={{ marginTop: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${placeText(name)} 또 가고 싶어요`}
        accessibilityState={{ selected: !!open }}
        onPress={() => {
          if (open) return;
          const r = store.markRevisit(trip.id, placeId);
          setMessage(r.message);
        }}
        style={{ alignSelf: "flex-start", height: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: "center", backgroundColor: open ? ui.dangerSoft : ui.subtle }}
      >
        <Text style={{ fontSize: 16, fontWeight: "700", color: open ? ui.danger : ui.ink }}>{open ? "♥ 또 갈 곳에 넣었어요" : "♡ 또 가고 싶어요"}</Text>
      </Pressable>
      {open && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
          {WHEN.map((w) => (
            <Pressable
              key={w}
              accessibilityRole="button"
              accessibilityState={{ selected: when === w }}
              onPress={() => {
                const rest = (open.note || "").split("\n").slice(1).join("\n");
                store.setPlaceNote(trip.id, open.id, ["또 가고 싶어요" + (w === "언제든" ? "" : ` · ${w}`), rest].filter(Boolean).join("\n"));
              }}
              style={{ height: 30, paddingHorizontal: 10, borderRadius: 15, justifyContent: "center", borderWidth: 1, borderColor: when === w ? ui.ink : ui.line, backgroundColor: when === w ? ui.ink : ui.surface }}
            >
              <Text style={{ fontSize: 16, color: when === w ? "#fff" : ui.ink }}>{w}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!message && <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>{message}</Text>}
    </View>
  );
}

export function RevisitList({ trip, entries }: { trip: Trip; entries: Entry[] }) {
  const rows = entries
    .map((e) => ({ e, id: e.placeId || e.location?.placeId }))
    .filter((r): r is { e: Entry; id: string } => !!r.id && !!trip.importedPlaces?.some((p) => p.id === r.id));
  if (!rows.length) return null;
  return (
    <View style={{ paddingVertical: 12, marginBottom: 8, borderBottomWidth: 1, borderColor: ui.line }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>오늘 다녀온 곳</Text>
      <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 }}>
        또 가고 싶은 곳은 ♡를 누르면 다음 AI 일정에 꼭 넣어요. 오늘 방문 기록은 그대로 남아요.
      </Text>
      {rows.map(({ e, id }) => (
        <View key={e.id} style={{ paddingVertical: 10 }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>{`✓ ${placeText(e.name)}`}</Text>
          <RevisitButton trip={trip} placeId={id} name={e.name} />
        </View>
      ))}
    </View>
  );
}
