import React, { useState } from "react";
import { useRouter } from "expo-router";
import { Text, Pressable, StyleSheet, View } from "react-native";
import { Action, Page } from "../ui";
import { Sheet } from "../sheet";
import { Tick } from "../tick";
import { useTrips } from "../store";
import { localToday } from "../planner";
import { TripRow } from "../tripCards";
import { cityLabel } from "../segments";
import { ui } from "../theme";

// 여행 관리: the compact, no-pictures-first side of the trip list. Tap a trip to edit it, 선택 to
// delete several, and bring deleted ones back. Nothing here is ever removed for good.
export default function ManageTrips() {
  const router = useRouter();
  const { trips, deletedTrips, restoreTrip, deleteTrips } = useTrips();
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const today = localToday();
  const selected = trips.filter((t) => selection.has(t.id));
  const all = trips.length > 0 && selected.length === trips.length;
  function toggleMode() {
    setSelecting(!selecting);
    setSelection(new Set());
    setMessage("");
  }
  const toggle = (id: string) =>
    setSelection((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const word = (text: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.word}>
      <Text style={styles.wordText}>{text}</Text>
    </Pressable>
  );
  return (
    <>
      <Page
        footer={
          selecting ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`선택한 ${selected.length}개 여행 삭제`}
              accessibilityState={{ disabled: !selected.length }}
              disabled={!selected.length}
              onPress={() => setConfirm(true)}
              style={[styles.remove, { opacity: selected.length ? 1 : 0.4 }]}
            >
              <Text style={{ fontSize: 17, fontWeight: "600", color: ui.danger }}>
                {selected.length ? `${selected.length}개 삭제` : "삭제할 여행을 골라 주세요"}
              </Text>
            </Pressable>
          ) : undefined
        }
      >
        <View style={styles.bar}>
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontSize: 16, color: ui.muted }}>
            {selecting ? `${selected.length}개 선택` : "누르면 이름·날짜·도시·사진을 바꿀 수 있어요."}
          </Text>
          {selecting && word(all ? "선택 해제" : "전체 선택", () => setSelection(all ? new Set() : new Set(trips.map((t) => t.id))))}
          {(selecting || trips.length > 0) && word(selecting ? "완료" : "선택", toggleMode)}
        </View>
        {!!message && <Text accessibilityRole="alert" style={styles.message}>{message}</Text>}
        {trips.map((t) => (
          <TripRow
            key={t.id}
            trip={t}
            today={today}
            {...(selecting
              ? {
                  accessibilityRole: "checkbox" as const,
                  accessibilityState: { checked: selection.has(t.id) },
                  accessibilityLabel: `${t.name} 선택`,
                  left: <Tick on={selection.has(t.id)} />,
                  onPress: () => toggle(t.id),
                }
              : {
                  accessibilityLabel: `${t.name} 정보 수정`,
                  right: <Text style={{ fontSize: 16, color: ui.muted }}>수정</Text>,
                  onPress: () => router.push({ pathname: "/trip/[tripId]/edit", params: { tripId: t.id } }),
                })}
          />
        ))}
        {!trips.length && <Text style={styles.message}>아직 여행이 없어요.</Text>}
        {deletedTrips.length > 0 && !selecting && (
          <View style={{ marginTop: 32 }}>
            <Text accessibilityRole="header" style={styles.title}>삭제한 여행</Text>
            <Text style={{ fontSize: 16, lineHeight: 23, color: ui.muted }}>일정과 저장한 장소가 그대로 남아 있어요.</Text>
            {deletedTrips.map((t) => (
              <View key={t.id} style={styles.deleted}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink }}>{t.name}</Text>
                  <Text numberOfLines={1} style={{ fontSize: 16, color: ui.muted }}>{cityLabel(t)}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t.name} 복원`}
                  onPress={() => {
                    const r = restoreTrip(t.id);
                    setMessage(r.message);
                  }}
                  style={styles.restore}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>복원</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </Page>
      <Sheet visible={confirm} title={`${selected.length}개 여행을 삭제할까요?`} onClose={() => setConfirm(false)}>
        <Text style={{ fontSize: 17, lineHeight: 25, color: ui.ink, marginBottom: 12 }}>
          일정과 저장한 장소도 함께 숨겨져요. 아래 ‘삭제한 여행’에서 언제든 복원할 수 있어요.
        </Text>
        <Action
          title="선택한 여행 삭제"
          onPress={() => {
            const r = deleteTrips(selected.map((t) => t.id));
            setConfirm(false);
            setMessage(r.message);
            if (r.ok) {
              setSelecting(false);
              setSelection(new Set());
            }
          }}
        />
        <Action title="취소" secondary onPress={() => setConfirm(false)} />
      </Sheet>
    </>
  );
}
const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  word: { minHeight: 44, minWidth: 48, alignItems: "flex-end", justifyContent: "center", paddingLeft: 12 },
  wordText: { fontSize: 17, fontWeight: "600", color: ui.ink },
  message: { fontSize: 16, lineHeight: 24, color: ui.ink, marginVertical: 8 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: "700", color: ui.ink },
  deleted: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 68, borderBottomWidth: 1, borderColor: ui.hair },
  restore: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: ui.line, alignItems: "center", justifyContent: "center", backgroundColor: ui.surface },
  remove: { minHeight: 50, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: ui.dangerSoft },
});
