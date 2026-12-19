import React, { useState } from "react";
import { View, Text } from "react-native";
import type { Day, Trip } from "./data";
import { dateLabel } from "./data";
import { PlaceSearch } from "./placeSearch";
import { searchCities } from "./segments";
import { addQuickEntry, quickAddTime } from "./itineraryChat";
import { Action, Field, Label, P } from "./ui";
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
        <Text style={{ fontSize: 14, lineHeight: 21, color: ui.muted, marginTop: 6 }}>
          📍 {address}
        </Text>
      )}
      <View style={{ marginTop: 12 }}>
        <Label>시간</Label>
        <Field
          accessibilityLabel="방문 시간"
          value={time}
          onChangeText={(v) => {
            setTime(v);
            setError("");
          }}
          maxLength={5}
          placeholder="15:30"
          keyboardType="numbers-and-punctuation"
        />
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 14, color: ui.danger, marginBottom: 8 }}>
          {error}
        </Text>
      )}
      <Action
        title={name.trim() ? `${name.trim()} 추가` : "추가"}
        disabled={!name.trim()}
        onPress={() => {
          const r = addQuickEntry(trip, day.date, { name, time: time.trim(), address });
          if (r.error) return setError(r.error);
          const message = onSave(r.days);
          if (message) setError(message);
        }}
      />
    </View>
  );
}
