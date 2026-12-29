import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Entry, Trip } from "./data";
import { placeDates, datesText } from "./savedSearch";
import { citiesOn } from "./segments";
import { localToday } from "./planner";
import { type WhenPick, defaultWhen, shownWhen } from "./moveDay";
import { useGoodSpots } from "./goodSpotUI";
import type { HoursTarget } from "./placeHours";
import { WhenPicker } from "./whenPicker";
import { Action, Label, P } from "./ui";
import { ui } from "./theme";

/** When this place is on the schedule: each visit can be moved right here, and visited once more. */
export function PlaceVisits({ trip, visits, onOpen, onMove, onMore }: {
  trip: Trip;
  visits: { date: string; entry: Entry }[];
  onOpen: (date: string) => void;
  onMove: (date: string, entryId: string) => void;
  /** Missing while the place can't be added (its address is not checked yet). */
  onMore?: () => void;
}) {
  return (
    <View>
      {visits.map(({ date, entry }, i) => {
        const when = entry.visitedOn ? "다녀옴" : shownWhen(trip, date, entry);
        return (
          <View
            key={date + entry.id}
            style={{ minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: i < visits.length - 1 ? 1 : 0, borderColor: ui.line }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${datesText([date])} 일정 보기`}
              onPress={() => onOpen(date)}
              style={{ flex: 1, minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ fontSize: 17, fontWeight: "600", color: ui.ink }}>
                {datesText([date])} <Text style={{ fontSize: 16, fontWeight: "400", color: ui.muted }}>{when}</Text>
              </Text>
            </Pressable>
            {!entry.visitedOn && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${datesText([date])} ${when}, 날짜 변경`}
                onPress={() => onMove(date, entry.id)}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }}
              >
                <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>날짜 변경</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {!!onMore && <Action title="＋ 한 번 더 가기" tone="link" onPress={onMore} />}
    </View>
  );
}

/** Pick one or more days for one more visit to a place already on the schedule (its own day too), each with its own part of the day. */
export function MoreDays({ trip, entry, placeId, city, category, target, onAdd }: {
  trip: Trip;
  /** The visit about to be added, for the times of day that suit it. */
  entry: Entry;
  placeId: string;
  /** The place's city: days spent elsewhere are marked, not blocked. */
  city?: string;
  category?: string;
  target?: HoursTarget;
  /** Returns a problem to show, or "" when every day was added. */
  onAdd: (visits: { date: string; pick: WhenPick }[]) => string;
}) {
  const [picked, setPicked] = useState<Record<string, WhenPick>>({});
  const [error, setError] = useState("");
  const { spots } = useGoodSpots(trip, entry, { city, category, target });
  const goodOn = (date: string) => spots.find((s) => s.date === date);
  const on = new Set(placeDates(trip, placeId));
  const inCity = (date: string) => !city || citiesOn(trip, date).some((c) => c.city.toLowerCase() === city.toLowerCase());
  const today = localToday();
  const free = trip.days.filter((d) => (d.date >= today || trip.end < today));
  const here = free.filter((d) => inCity(d.date));
  const elsewhere = free.filter((d) => !inCity(d.date));
  const dates = Object.keys(picked).sort();
  const chips = (days: typeof free) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
      {days.map((d) => {
        const checked = d.date in picked;
        return (
          <Pressable
            key={d.date}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel={`${datesText([d.date])}에 추가`}
            onPress={() => {
              setError("");
              setPicked((now) => {
                const good = goodOn(d.date);
                const { [d.date]: old, ...rest } = now;
                return old === undefined ? { ...now, [d.date]: good ? { when: good.when, after: good.spot.after } : { when: defaultWhen(trip, d.date) } } : rest;
              });
            }}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 13,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: checked ? ui.ink : ui.line,
              backgroundColor: checked ? ui.lemon : ui.surface,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: checked ? "700" : "500", color: ui.ink }}>{datesText([d.date])}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <View>
      <P>{datesText([...on])} 일정은 그대로 두고 더 넣어요. 같은 날 또 가도 돼요. 가고 싶은 날을 모두 고르세요.</P>
      {!free.length && <P>앞으로 남은 여행 날이 없어요.</P>}
      {chips(here)}
      {!!elsewhere.length && (
        <>
          <Label>다른 도시에 있는 날</Label>
          {chips(elsewhere)}
        </>
      )}
      {dates.map((date) => (
        <WhenPicker
          key={date}
          trip={trip}
          date={date}
          entry={entry}
          pick={picked[date]}
          good={goodOn(date)}
          label={`${datesText([date])} 언제 갈까요?`}
          onPick={(next) => {
            setError("");
            setPicked((now) => ({ ...now, [date]: next }));
          }}
        />
      ))}
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.danger, marginBottom: 8 }}>{error}</Text>
      )}
      <Action
        title={dates.length > 1 ? `${dates.length}일에 추가` : "이 날에 추가"}
        tone="primary"
        disabled={!dates.length}
        onPress={() => setError(onAdd(dates.map((date) => ({ date, pick: picked[date] }))))}
      />
    </View>
  );
}
