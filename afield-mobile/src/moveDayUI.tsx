import React, { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import type { Day, Trip } from "./data";
import { pinnedTime } from "./dayReorder";
import { entryCity } from "./entryPlace";
import { type WhenPick, alreadyOn, moveStop, readPick, shownWhen, stopBefore, toWhen } from "./moveDay";
import { hoursOn } from "./placeHours";
import type { HoursTarget } from "./placeHours";
import { hours } from "./placeHoursStore";
import { StopHours, useHours } from "./placeHoursUI";
import { localToday } from "./planner";
import { placeText } from "./placeText";
import { datesText } from "./savedSearch";
import { citiesOn } from "./segments";
import { exactTime } from "./timeOfDay";
import { TimeFields } from "./timeField";
import { Action, Label } from "./ui";
import { WhenPicker } from "./whenPicker";
import { ui } from "./theme";

/** Pick a day, a part of it and the order there, then one button moves the stop. Nothing else to review or save. */
export function MoveDay({ trip, date, entryId, target, onMove }: {
  trip: Trip;
  /** The day the stop is on now. */
  date: string;
  entryId: string;
  /** For opening hours; missing while the place has no checked address. */
  target?: HoursTarget;
  /** Returns a problem to show, or "" when saved. */
  onMove: (days: Day[], message: string, to: string) => string;
}) {
  const entry = trip.days.find((d) => d.date === date)?.items.find((e) => e.id === entryId);
  const byClock = !!entry && exactTime(trip, date, entry);
  const start = entry ? shownWhen(trip, date, entry) : "";
  const [to, setTo] = useState(date);
  // Where it is now; the order stays picked only while the day and the part stay the same.
  const [pick, setPick] = useState<WhenPick>({ when: start, after: stopBefore(trip, date, entryId) });
  const [error, setError] = useState("");
  const known = useHours(target);
  const query = target?.query;
  useEffect(() => {
    if (target) void hours.open(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  if (!entry) return null;
  const today = localToday();
  const city = entryCity(trip, date, entry).toLowerCase();
  const days = trip.days.filter((d) => d.date === date || d.date >= today || trip.end < today);
  const inCity = (d: Day) => d.date === date || citiesOn(trip, d.date).some((c) => c.city.toLowerCase() === city);
  const here = days.filter(inCity);
  const elsewhere = days.filter((d) => !inCity(d));
  const read = byClock ? undefined : readPick(trip, to, entry, pick);
  const when = read ? read.when : pick.when;
  const after = read?.spot?.after;
  const reordered = !byClock && to === date && when === start && after !== stopBefore(trip, date, entryId);
  const changed = to !== date || when !== start || reordered;
  const twice = to !== date && alreadyOn(trip, entry, to);

  function save() {
    const r = moveStop(trip, entryId, to, when, after);
    setError(r ? onMove(r.days, r.message, to) : "옮기지 못했어요. 날짜를 다시 골라 주세요.");
  }
  function press() {
    if (!pinnedTime(trip, date, entry!)) return save();
    Alert.alert(placeText(entry!.name), "시간이 정해진 예약·항공 일정이에요. 예약 자체는 바뀌지 않아요. 그래도 옮길까요?", [
      { text: "취소", style: "cancel" },
      { text: "네", onPress: save },
    ]);
  }
  const chip = (key: string, text: string, on: boolean, label: string, go: () => void, note = "") => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={note ? `${label}, ${note}` : label}
      onPress={() => {
        setError("");
        go();
      }}
      style={[st.chip, on && st.on]}
    >
      <Text style={[st.chipText, on && { fontWeight: "700" }]}>{text}</Text>
      {!!note && <Text style={[st.note, note === "휴무" && { color: ui.danger }]}>{note}</Text>}
    </Pressable>
  );
  const dayChips = (list: Day[]) => (
    <View accessibilityRole="radiogroup" style={st.chips}>
      {list.map((d) => {
        const shut = known && typeof known === "object" && hoursOn(known, d.date).kind === "closed";
        return chip(d.date, datesText([d.date]), d.date === to, datesText([d.date]), () => {
          setTo(d.date);
          setPick({ when: pick.when, ...(d.date === date && pick.when === start ? { after: stopBefore(trip, date, entryId) } : {}) });
        }, d.date === date ? "지금" : shut ? "휴무" : "");
      })}
    </View>
  );
  return (
    <View>
      <Text style={st.name}>{placeText(entry.name)}</Text>
      <Text style={st.muted}>{`지금 ${datesText([date])} ${start}`}</Text>
      <Label>언제로 옮길까요?</Label>
      {dayChips(here)}
      {!!elsewhere.length && (
        <>
          <Label>다른 도시에 있는 날</Label>
          {dayChips(elsewhere)}
        </>
      )}
      {byClock ? (
        <TimeFields items={[{ label: "시각", value: when, onChange: (time) => { setError(""); setPick({ when: time }); } }]} />
      ) : (
        <WhenPicker
          trip={trip}
          date={to}
          entry={entry}
          pick={pick}
          onPick={(next) => {
            setError("");
            setPick(next);
          }}
        />
      )}
      <StopHours target={target} date={to} when={when} />
      {twice && <Text style={st.muted}>이날 일정에 이미 있는 곳이에요. 옮기면 이날 두 번 가요.</Text>}
      {!!error && <Text accessibilityRole="alert" style={[st.muted, { color: ui.danger }]}>{error}</Text>}
      <View style={{ marginTop: 12 }}>
        <Action
          title={!changed ? "옮길 날을 골라 주세요" : reordered ? "이 순서로 옮기기" : to === date ? `${toWhen(when)} 옮기기` : `${datesText([to])} ${toWhen(when)} 옮기기`}
          tone="primary"
          disabled={!changed || !when}
          onPress={press}
        />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  name: { fontSize: 20, lineHeight: 27, fontWeight: "800", color: ui.ink },
  muted: { fontSize: 16, lineHeight: 23, color: ui.muted, marginBottom: 14 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  chip: {
    minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13,
    borderRadius: 10, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface,
  },
  on: { borderColor: ui.ink, backgroundColor: ui.lemon },
  chipText: { fontSize: 16, fontWeight: "500", color: ui.ink },
  note: { fontSize: 16, color: ui.muted },
});
