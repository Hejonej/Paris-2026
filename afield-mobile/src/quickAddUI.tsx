import React, { useState } from "react";
import { View, Text } from "react-native";
import type { Day, Trip } from "./data";
import { dateLabel } from "./data";
import { PlaceSearch } from "./placeSearch";
import { searchCities } from "./segments";
import { addQuickEntry, quickAddTime } from "./itineraryChat";
import { Action, Field, Label, P } from "./ui";
import { COMMON_TIMES, TimeFields } from "./timeField";
import { ui } from "./theme";

/** Add a place found on the way straight into the day: search it, or just type a name. */
export function QuickAdd({
  trip,
  day,
  onSave,
}: {
  trip: Trip;
  day: Day;
  onSave: (days: Day[]) => string;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [time, setTime] = useState(() => quickAddTime(day));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const cities = searchCities(trip, day.date);
  return (
    <View>
      <P>{dateLabel(day.date)} 일정에 바로 넣어요. 지도에서 찾거나 이름만 적어도 돼요.</P>
      <Label>장소</Label>
      <PlaceSearch
        city={cities[0]?.city || trip.city}
        country={cities[0]?.country || trip.country}
        choices={cities.length > 1 ? cities : undefined}
        name={name}
        onNameChange={(v) => {
          setName(v);
          setAddress("");
          setError("");
        }}
        onSelect={(m) => {
          setName(m.name);
          setAddress(m.query || m.address);
          setError("");
        }}
      />
      {!!address && (
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 6 }}>
          📍 {address}
        </Text>
      )}
      <View style={{ marginTop: 12 }}>
        <TimeFields
          items={[
            {
              label: "방문 시간",
              value: time,
              onChange: (v) => {
                setTime(v);
                setError("");
              },
              quick: COMMON_TIMES,
            },
          ]}
        />
      </View>
      <Label>한 줄 설명 · 선택</Label>
      <Field
        accessibilityLabel="한 줄 설명"
        value={note}
        onChangeText={setNote}
        maxLength={160}
        placeholder="예: 물, 간식 사기 · 친구 추천"
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
      />
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger, marginBottom: 8 }}>
          {error}
        </Text>
      )}
      <Action
        title={name.trim() ? `${name.trim()} 추가` : "추가"}
        disabled={!name.trim()}
        onPress={() => {
          const r = addQuickEntry(trip, day.date, { name, time: time.trim(), address, note });
          if (r.error) return setError(r.error);
          const message = onSave(r.days);
          if (message) setError(message);
        }}
      />
    </View>
  );
}
