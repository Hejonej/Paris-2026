import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Image, Alert, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TaskRow } from "../../../../taskRow";
import { Page, H, P, Label, Action, Field, s } from "../../../../ui";
import { Sheet } from "../../../../sheet";
import { useTripParams } from "../../../../route";
import { useTrips } from "../../../../store";
import { dateLabel } from "../../../../data";
import { localToday } from "../../../../planner";
import type { JournalEntry } from "../../../../data";
import { chooseTripPhoto } from "../../../../tripPhoto";
import { ui } from "../../../../theme";
export default function Journal() {
  const {
    tripId,
    entryId: requestedEntryId,
    date: requestedDate,
    writeRecord,
  } = useTripParams();
  const openedRecord = useRef("");
  const store = useTrips();
  const trip = store.trips.find((t) => t.id === tripId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [entryId, setEntryId] = useState("");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [photoUri, setPhotoUri] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const picking = useRef(false);
  const saving = useRef(false);
  const photoSession = useRef(0);
  const records = [...(trip?.journal || [])].sort(
    (a, b) =>
      b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
  // One day at a time (today first): a flat list of the whole trip buried new or changed stops.
  const today = localToday();
  const locations =
    trip?.days
      .flatMap((day) =>
        day.items
          .filter((e) => !e.anchorKey || !!e.location)
          .map((entry) => ({ date: day.date, entry })),
      ) || [];
  const placeDays = [...new Set(locations.map((x) => x.date))];
  const defaultDay =
    placeDays.find((d) => d === today) ||
    [...placeDays].reverse().find((d) => d < today && locations.some((x) => x.date === d && x.entry.visitedOn)) ||
    [...placeDays].reverse().find((d) => d < today) ||
    placeDays[0] ||
    "";
  const [pickDate, setPickDate] = useState("");
  const shownDay = pickDate || defaultDay;
  const dayLocations = locations.filter((x) => x.date === shownDay);
  const recordedIds = new Set((trip?.journal || []).map((r) => r.date + r.entryId));
  const unrecordedToday = locations.filter(
    (x) => x.date === today && x.entry.visitedOn && !recordedIds.has(x.date + x.entry.id),
  );
  function start(record?: JournalEntry) {
    photoSession.current++;
    saving.current = false;
    setEditing(record || null);
    setNote(record?.note || "");
    setPhotoUri(record?.photoUri || "");
    setDate(record?.date || "");
    setEntryId(record?.entryId || "");
    setPickDate(record?.date || "");
    setError("");
    setConfirmDelete(false);
    setOpen(true);
  }
  useEffect(() => {
    if (
      !store.ready ||
      !trip ||
      !writeRecord ||
      openedRecord.current === writeRecord
    )
      return;
    const requested = trip.days
      .find((d) => d.date === requestedDate)
      ?.items.find((e) => e.id === requestedEntryId);
    if (!requested) return;
    openedRecord.current = writeRecord;
    const record = trip.journal?.find(
      (r) => r.entryId === requestedEntryId && r.date === requestedDate,
    );
    start(record);
    if (!record) {
      setEntryId(requestedEntryId);
      setDate(requestedDate);
    }
  }, [store.ready, tripId, writeRecord]);
  function close() {
    photoSession.current++;
    setOpen(false);
  }
  function requestClose() {
    if (
      note !== (editing?.note || "") ||
      photoUri !== (editing?.photoUri || "")
    ) {
      Alert.alert(
        "작성 중인 기록을 닫을까요?",
        "저장하지 않은 내용은 사라져요.",
        [
          { text: "계속 쓰기", style: "cancel" },
          { text: "저장하지 않고 닫기", style: "destructive", onPress: close },
        ],
      );
    } else close();
  }
  async function photo() {
    if (picking.current) return;
    const session = photoSession.current;
    picking.current = true;
    setBusy(true);
    setError("");
    try {
      const uri = await chooseTripPhoto("journal-photos");
      if (uri && session === photoSession.current) setPhotoUri(uri);
    } catch {
      if (session === photoSession.current)
        setError("사진을 가져오지 못했어요. 다른 사진을 선택해 주세요.");
    } finally {
      picking.current = false;
      setBusy(false);
    }
  }
  function save() {
    if (saving.current || picking.current) return;
    const r = store.saveJournal(tripId, {
      id: editing?.id,
      date,
      entryId,
      note,
      photoUri: photoUri || undefined,
    });
    if (!r.ok) {
      setError(r.message);
      return;
    }
    saving.current = true;
    close();
  }
  return (
    <Page>
      <H>기록</H>
      <Action
        title="＋ 방문 기록 남기기"
        tone="primary"
        onPress={() => start()}
      />
      {!!unrecordedToday.length && (
        <View style={{ marginTop: 12 }}>
          <TaskRow
            icon="camera-outline"
            text={`오늘 다녀온 곳 ${unrecordedToday.length}곳`}
            action="남기기"
            onPress={() => {
              start();
              setPickDate(today);
            }}
          />
        </View>
      )}
      {!records.length && (
        <View style={{ paddingVertical: 40 }}>
          <Text style={s.title}>아직 기록이 없어요</Text>
          <P>다녀온 곳에 사진 한 장, 짧은 기억을 남겨 보세요.</P>
        </View>
      )}
      {records.map((record, index) => (
        <View key={record.id}>
          {(index === 0 || records[index - 1].date !== record.date) && (
            <Text style={js.dayTitle}>{dateLabel(record.date)}</Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${record.placeName} 기록 수정`}
            onPress={() => start(record)}
            style={js.row}
          >
            {record.photoUri ? (
              <Image
                source={{ uri: record.photoUri }}
                accessibilityLabel={`${record.placeName} 기록 사진`}
                style={js.thumb}
              />
            ) : (
              <View style={[js.thumb, { alignItems: "center", justifyContent: "center", backgroundColor: ui.lemon }]}>
                <Ionicons name="footsteps-outline" size={24} color={ui.ink} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 24, fontWeight: "700", color: ui.ink }}>
                {record.placeName}
              </Text>
              {!!record.note && (
                <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 4 }}>
                  {record.note}
                </Text>
              )}
            </View>
            <Ionicons name="chevron-forward" size={18} color={ui.muted} />
          </Pressable>
        </View>
      ))}
      <Sheet
        visible={open}
        title={editing ? "기록 수정" : "방문 기록 남기기"}
        onClose={requestClose}
      >
        {editing ? (
          <>
            <Label>{dateLabel(editing.date)}</Label>
            <Text style={s.title}>{editing.placeName}</Text>
          </>
        ) : writeRecord && requestedEntryId === entryId && !!entryId ? (
          <>
            <Label>{dateLabel(date)}</Label>
            <Text style={s.title}>
              {
                locations.find((x) => x.entry.id === entryId && x.date === date)
                  ?.entry.name
              }
            </Text>
            <Action
              title="다른 장소 선택"
              tone="link"
              onPress={() => setEntryId("")}
            />
          </>
        ) : (
          <>
            <Label>방문한 장소 선택</Label>
            {!locations.length && (
              <P>
                먼저 일정에 장소를 추가해 주세요. 기록은 선택한 일정의 장소에
                연결해요.
              </P>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {(trip?.days || []).map((d) => (
                <Pressable
                  key={d.date}
                  accessibilityRole="button"
                  accessibilityState={{ selected: d.date === shownDay }}
                  onPress={() => setPickDate(d.date)}
                  style={[js.dayChip, d.date === shownDay && { backgroundColor: ui.lemon, borderColor: ui.ink }]}
                >
                  <Text style={{ fontSize: 16, fontWeight: d.date === shownDay ? "800" : "600", color: ui.ink }}>
                    {d.date === today ? "오늘" : `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}`}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {!!locations.length && !dayLocations.length && (
              <P>이 날은 일정에 장소가 없어요.</P>
            )}
            {dayLocations.map(({ entry, date: d }) => {
              const on = entryId === entry.id && date === d;
              return (
                <Pressable
                  key={d + entry.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    setEntryId(entry.id);
                    setDate(d);
                    setError("");
                  }}
                  style={[js.pick, on && { backgroundColor: ui.lemon, borderColor: ui.ink }]}
                >
                  <Ionicons
                    name={on ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={on ? ui.ink : ui.muted}
                  />
                  <Text style={{ flex: 1, fontSize: 16, fontWeight: on ? "700" : "500", color: ui.ink }} numberOfLines={1}>
                    {entry.name}
                  </Text>
                  {!!entry.visitedOn && <Ionicons name="checkmark-circle" size={18} color={ui.ink} />}
                  {recordedIds.has(d + entry.id) && <Text style={{ fontSize: 16, color: ui.muted }}>기록 있음</Text>}
                </Pressable>
              );
            })}
          </>
        )}
        <View style={{ marginTop: 20 }}>
          <Label>사진 · 선택</Label>
          {!!photoUri && (
            <Image
              source={{ uri: photoUri }}
              accessibilityLabel="기록 사진 미리보기"
              style={{
                width: "100%",
                height: 180,
                borderRadius: 8,
                marginBottom: 12,
              }}
            />
          )}
          <Action
            title={busy ? "사진 불러오는 중…" : "사진 선택"}
            tone="secondary"
            disabled={busy}
            onPress={photo}
          />
          {!!photoUri && (
            <Action
              title="사진 빼기"
              tone="link"
              disabled={busy}
              onPress={() => setPhotoUri("")}
            />
          )}
        </View>
        <View style={{ marginTop: 20 }}>
          <Label>짧은 메모 · {note.length}/280</Label>
          <Field
            accessibilityLabel="기록 메모"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={280}
            placeholder="직접 보고 느낀 것, 다음에도 기억하고 싶은 것"
            style={{ minHeight: 100 }}
          />
        </View>
        {!!error && (
          <Text
            accessibilityRole="alert"
            style={{ color: ui.danger, marginVertical: 12 }}
          >
            {error}
          </Text>
        )}
        <Action
          title="기록 저장"
          tone="primary"
          disabled={busy || !entryId || (!note.trim() && !photoUri)}
          onPress={save}
        />
        {editing && (
          <Action
            title="이 기록 삭제"
            tone="link"
            onPress={() => setConfirmDelete(true)}
          />
        )}
        {confirmDelete && editing && (
          <View
            style={{
              padding: 14,
              backgroundColor: ui.dangerSoft,
              marginTop: 12,
              borderRadius: 8,
            }}
          >
            <P>
              이 기록의 사진과 메모를 목록에서 삭제할까요? 일정은 그대로예요.
            </P>
            <Action
              title="기록 삭제 확인"
              onPress={() => {
                const r = store.deleteJournal(tripId, editing.id);
                if (r.ok) close();
                else setError(r.message);
              }}
            />
            <Action
              title="삭제 취소"
              tone="link"
              onPress={() => setConfirmDelete(false)}
            />
          </View>
        )}
        <P>
          사진과 메모는 이 기기에 저장해요. AI에 보내거나 자동으로 공유하지
          않아요.
        </P>
      </Sheet>
    </Page>
  );
}

const js = StyleSheet.create({
  dayTitle: { fontSize: 20, fontWeight: "800", color: ui.ink, marginTop: 24, marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 12,
    marginBottom: 8,
    borderRadius: 16,
    backgroundColor: ui.surface,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: ui.line },
  dayChip: { minHeight: 40, paddingHorizontal: 14, justifyContent: "center", borderRadius: 20, borderWidth: 1.5, borderColor: ui.line, backgroundColor: ui.surface },
  pick: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: ui.line,
  },
});
