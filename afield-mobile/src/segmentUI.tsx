import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Action, Label, P } from "./ui";
import { CitySearch, DateField } from "./tripFields";
import { ui } from "./theme";
import { useTrips } from "./store";
import { segmentError, tripSegments } from "./segments";
import type { Trip, TripSegment } from "./data";

const uid = () => `seg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const md = (d: string) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : "");
export const segmentText = (list: TripSegment[]) =>
  list.map((s) => `${s.city} ${md(s.start)}–${md(s.end)}`).join(" · ");

// Cities by date inside one chapter. Saved on its own; flights and stays are unaffected.
export function SegmentEditor({ trip }: { trip: Trip }) {
  const store = useTrips();
  const initial = () => (trip.start ? tripSegments(trip).map((s) => ({ ...s })) : []);
  const [list, setList] = useState<TripSegment[]>(initial);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const key = JSON.stringify(trip.segments || []) + trip.start + trip.end + trip.city;
  useEffect(() => setList(initial()), [key]);
  if (!trip.start)
    return <P>여행 날짜를 먼저 정하면 날짜별로 도시를 나눌 수 있어요.</P>;
  const change = (i: number, patch: Partial<TripSegment>) => {
    setList((l) => l.map((s, j) => (j === i ? { ...s, ...patch } : s)));
    setMessage("");
    setError("");
  };
  const dirty = JSON.stringify(list) !== JSON.stringify(initial());
  return (
    <View>
      <P>
        여행 중에 도시를 옮기면 날짜별로 나눠 주세요. 이동하는 날은 앞뒤 구간에 함께 넣어도 돼요.
        장소 검색과 AI 일정 제안이 그날의 도시를 기준으로 해요.
      </P>
      {list.map((s, i) => (
        <View key={s.id} style={{ borderTopWidth: i ? 1 : 0, borderColor: ui.line, paddingTop: i ? 12 : 0 }}>
          <Label>{`구간 ${i + 1}`}</Label>
          <CitySearch
            value={s.city}
            country={s.country || ""}
            onChange={(city, country) => change(i, { city, country: country || undefined })}
          />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <DateField label={`구간 ${i + 1} 시작`} value={s.start} minimum={trip.start} onChange={(v) => change(i, { start: v })} />
            <DateField label={`구간 ${i + 1} 끝`} value={s.end} minimum={s.start} onChange={(v) => change(i, { end: v })} />
          </View>
          {list.length > 1 && (
            <Action title={`구간 ${i + 1} 삭제`} tone="link" onPress={() => setList((l) => l.filter((_, j) => j !== i))} />
          )}
        </View>
      ))}
      <Action
        title="＋ 도시 추가"
        secondary
        onPress={() => {
          const last = list[list.length - 1];
          const start = last?.end || trip.start;
          setList([...list, { id: uid(), city: "", start, end: trip.end }]);
        }}
      />
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginBottom: 12 }}>
          {error}
        </Text>
      )}
      {!!message && <P>{message}</P>}
      <Action
        title="도시 구간 저장"
        disabled={!dirty}
        onPress={() => {
          const problem = segmentError(trip, list);
          if (problem) return setError(problem);
          const r = store.setSegments(trip.id, list);
          if (!r.ok) setError(r.message);
          else setMessage(r.message);
        }}
      />
    </View>
  );
}
