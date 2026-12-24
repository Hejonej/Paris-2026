import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Entry, Trip } from "./data";
import { topSpots } from "./goodSpot";
import { useGoodSpots } from "./goodSpotUI";
import { type WhenPick, defaultWhen } from "./moveDay";
import type { HoursTarget } from "./placeHours";
import { HoursSource } from "./placeHoursUI";
import { localToday } from "./planner";
import { datesText, placeDates } from "./savedSearch";
import { citiesOn } from "./segments";
import { Action, Label } from "./ui";
import { WhenPicker } from "./whenPicker";
import { radius, ui } from "./theme";

/**
 * Where to put a saved place: the best spots first, already picked, so one tap adds it. Any other
 * day, part of the day and order is one row further down.
 */
export function AddVisit({ trip, entry, city, category, target, askedDate, onAdd, onLater }: {
  trip: Trip;
  /** The visit about to be added. */
  entry: Entry;
  city?: string;
  category?: string;
  target?: HoursTarget;
  /** The traveler came from this very day: only that day is suggested. */
  askedDate?: string;
  /** Returns a problem to show, or "" when added. */
  onAdd: (date: string, pick: WhenPick) => string;
  /** Leave it to the AI plan. */
  onLater: () => void;
}) {
  const today = localToday();
  const { spots, looking } = useGoodSpots(trip, entry, { city, category, target, date: askedDate });
  const top = topSpots(spots);
  const ahead = trip.days.filter((d) => d.date >= today || trip.end < today || d.date === askedDate);
  const [choice, setChoice] = useState<number | "own">(0);
  const [ownDate, setOwnDate] = useState("");
  const [ownPick, setOwnPick] = useState<WhenPick>();
  const [error, setError] = useState("");
  const own = choice === "own" || (!looking && !top.length);
  const best = own || looking ? undefined : top[choice as number] || top[0];
  // Never a day gone by: the best day, else the first one ahead in the place's own city.
  const inCity = (d: string) => !city || citiesOn(trip, d).some((c) => c.city.toLowerCase() === city.toLowerCase());
  const taken = new Set(entry.placeId ? placeDates(trip, entry.placeId) : []);
  const free = ahead.filter((d) => !taken.has(d.date));
  const date = ownDate || askedDate || top[0]?.date || (free.find((d) => inCity(d.date)) || free[0] || ahead[0] || trip.days[0]).date;
  const good = spots.find((s) => s.date === date);
  const pick = ownPick || (good ? { when: good.when, after: good.spot.after } : { when: defaultWhen(trip, date) });

  const mark = (on: boolean) => <View style={[st.dot, on && st.dotOn]} />;
  return (
    <View>
      {looking && <Text style={st.muted}>동선에 맞는 자리를 찾고 있어요…</Text>}
      {!looking && !!top.length && (
        <>
          <Label>추천 자리</Label>
          <View accessibilityRole="radiogroup" style={st.list}>
            {top.map((s, i) => {
              const on = !own && s === best;
              const where = [s.spot.number, s.spot.text].filter(Boolean).join(" · ");
              return (
                <Pressable
                  key={s.date + s.when}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`추천 ${datesText([s.date])} ${s.when}, ${[where, ...s.reasons].filter(Boolean).join(", ")}`}
                  onPress={() => {
                    setChoice(i);
                    setError("");
                  }}
                  style={[st.row, i > 0 && st.line, on && { backgroundColor: ui.lemon }]}
                >
                  {mark(on)}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.title}>{`${datesText([s.date])} ${s.when}`}</Text>
                    {!!where && <Text style={st.text}>{where}</Text>}
                    {s.reasons.map((r) => <Text key={r} style={st.why}>{r}</Text>)}
                  </View>
                </Pressable>
              );
            })}
          </View>
          {!!target && top.some((s) => s.reasons.some((r) => r.startsWith("영업"))) && <HoursSource targets={[target]} />}
        </>
      )}
      {!looking && !top.length && <Text style={st.muted}>추천할 만한 자리를 찾지 못했어요. 가고 싶은 날을 골라 주세요.</Text>}
      {!!top.length && (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: own }}
          accessibilityLabel="날짜를 직접 고를게요"
          onPress={() => {
            setChoice("own");
            setError("");
          }}
          style={st.own}
        >
          {mark(own)}
          <Text style={st.title}>날짜를 직접 고를게요</Text>
        </Pressable>
      )}
      {own && (
        <View style={{ marginTop: 8 }}>
          <View accessibilityRole="radiogroup" style={st.chips}>
            {ahead.map((d) => {
              const on = d.date === date;
              return (
                <Pressable
                  key={d.date}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={datesText([d.date])}
                  onPress={() => {
                    setOwnDate(d.date);
                    setOwnPick(undefined);
                    setError("");
                  }}
                  style={[st.chip, on && { borderColor: ui.slotLine, backgroundColor: ui.lemon }]}
                >
                  <Text style={[st.text, on && { fontWeight: "600" }]}>{datesText([d.date])}</Text>
                </Pressable>
              );
            })}
          </View>
          <WhenPicker
            trip={trip}
            date={date}
            entry={entry}
            pick={pick}
            good={good}
            label="하루 중 언제 갈까요?"
            onPick={(next) => {
              setOwnPick(next);
              setError("");
            }}
          />
        </View>
      )}
      {!!error && <Text accessibilityRole="alert" style={[st.muted, { color: ui.danger }]}>{error}</Text>}
      <Action
        title={best ? `${datesText([best.date])} ${best.when}에 넣기` : "이 날 일정에 추가"}
        tone="primary"
        disabled={!best && !own}
        onPress={() => setError(best ? onAdd(best.date, { when: best.when, after: best.spot.after }) : onAdd(date, pick))}
      />
      <Action title="아직 미정 · AI가 배치" tone="link" onPress={onLater} />
    </View>
  );
}

const st = StyleSheet.create({
  muted: { fontSize: 16, lineHeight: 23, color: ui.muted, marginBottom: 14 },
  list: { borderWidth: 1, borderColor: ui.line, borderRadius: radius.card, overflow: "hidden", marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  line: { borderTopWidth: 1, borderColor: ui.line },
  own: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 17, marginBottom: 6 },
  dot: { width: 20, height: 20, marginTop: 2, borderRadius: 10, borderWidth: 1.5, borderColor: ui.faint, backgroundColor: ui.surface },
  dotOn: { borderWidth: 6, borderColor: ui.ink },
  title: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  text: { fontSize: 16, lineHeight: 23, color: ui.ink },
  why: { fontSize: 16, lineHeight: 23, color: ui.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.chip, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
});
