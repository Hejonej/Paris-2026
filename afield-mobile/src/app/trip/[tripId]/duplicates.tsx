// 겹치는 장소 정리: two saved places that point at the same spot, side by side.
// Nothing is removed on its own: the traveler merges them or says they are different.
import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Page, H, P, Action } from "../../../ui";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { findDuplicates, keeperOf } from "../../../duplicates";
import { placeText } from "../../../placeText";
import { ui } from "../../../theme";
import type { ImportedPlace } from "../../../data";

export default function Duplicates() {
  const { tripId } = useTripParams();
  const store = useTrips();
  const router = useRouter();
  const trip = store.trips.find((t) => t.id === tripId);
  const pairs = findDuplicates(trip);
  const [message, setMessage] = useState("");
  const side = (p: ImportedPlace, keep: boolean) => (
    <View style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 10, backgroundColor: keep ? ui.surface : ui.subtle, borderWidth: 1, borderColor: keep ? ui.ink : ui.line }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: keep ? ui.ink : ui.muted, marginBottom: 4 }}>{keep ? "남길 이름" : "합쳐질 이름"}</Text>
      <Text numberOfLines={2} style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>{placeText(p.name)}</Text>
      <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 4 }}>{p.address || p.query}</Text>
      {!!p.note && <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginTop: 4 }}>{p.note}</Text>}
      <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>{`출처 ${p.sourcePostIds.length}개`}</Text>
    </View>
  );
  return (
    <Page>
      <H>{pairs.length ? `겹치는 장소 ${pairs.length}쌍` : "겹치는 장소가 없어요"}</H>
      <P>주소가 같은 장소예요. 합치면 메모와 출처 게시물을 한 곳에 모아요. 지우지는 않아요.</P>
      {!!message && <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.ink, marginBottom: 12 }}>{message}</Text>}
      {pairs.map(([a, b]) => {
        const [keep, drop] = keeperOf(trip!, a, b);
        return (
          <View key={a.id + b.id} style={{ paddingVertical: 16, borderBottomWidth: 1, borderColor: ui.line }}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {side(keep, true)}
              {side(drop, false)}
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${placeText(keep.name)} 하나로 합치기`}
                onPress={() => setMessage(store.mergePlaces(tripId, keep.id, drop.id).message)}
                style={{ flex: 1, height: 44, borderRadius: 10, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>하나로 합치기</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${placeText(keep.name)}와 ${placeText(drop.name)}는 다른 곳`}
                onPress={() => setMessage(store.markNotDuplicate(tripId, keep.id, drop.id).message)}
                style={{ flex: 1, height: 44, borderRadius: 10, backgroundColor: ui.subtle, alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ color: ui.ink, fontSize: 16, fontWeight: "600" }}>다른 곳이에요</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {!pairs.length && <Action title="가고 싶은 곳으로 돌아가기" secondary onPress={() => router.back()} />}
    </Page>
  );
}
