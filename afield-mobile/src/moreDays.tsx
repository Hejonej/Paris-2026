import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Trip } from "./data";
import { placeDates, datesText } from "./savedSearch";
import { citiesOn } from "./segments";
import { localToday } from "./planner";
import { suggestedVisitTime } from "./planning";
import { whenLabel } from "./timeOfDay";
import { TimeFields } from "./timeField";
import { Action, Label, P } from "./ui";
import { ui } from "./theme";

/** The days this place is on, each opening that day, and a way to add it to more of them. */
export function PlaceVisits({ trip, placeId, onOpen, onMore }: {
  trip: Trip;
  placeId: string;
  onOpen: (date: string) => void;
  /** Missing while the place can't be added (its address is not checked yet). */
  onMore?: () => void;
}) {
  const visits = trip.days.flatMap((d) =>
    d.items.filter((e) => (e.placeId || e.location?.placeId) === placeId).map((e) => ({ date: d.date, entry: e })),
  );
  return (
    <View>
      {visits.map(({ date, entry }) => (
        <Pressable
          key={date + entry.id}
          accessibilityRole="button"
          accessibilityLabel={`${datesText([date])} 일정 보기`}
          onPress={() => onOpen(date)}
          style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderColor: ui.line }}
        >
          <Text style={{ flex: 1, fontSize: 17, fontWeight: "600", color: ui.ink }}>{datesText([date])}</Text>
          <Text style={{ fontSize: 16, color: ui.muted }}>
            {entry.visitedOn ? "다녀옴" : whenLabel(trip, date, entry)}
          </Text>
          <Text style={{ fontSize: 22, color: ui.muted }}>›</Text>
        </Pressable>
      ))}
      {!!onMore && (
        <View style={{ marginTop: 12 }}>
          <Action title="다른 날에도 추가" tone="secondary" onPress={onMore} />
        </View>
      )}
    </View>
  );
}

/** Pick one or more other days for a place already on the schedule, each with its own time. */
export function MoreDays({ trip, placeId, city, onAdd }: {
  trip: Trip;
  placeId: string;
  /** The place's city: days spent elsewhere are marked, not blocked. */
  city?: string;
  /** Returns a problem to show, or "" when every day was added. */
  onAdd: (visits: { date: string; time: string }[]) => string;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const on = new Set(placeDates(trip, placeId));
  const inCity = (date: string) => !city || citiesOn(trip, date).some((c) => c.city.toLowerCase() === city.toLowerCase());
  const today = localToday();
  const free = trip.days.filter((d) => !on.has(d.date) && (d.date >= today || trip.end < today));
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
                const { [d.date]: old, ...rest } = now;
                return old === undefined ? { ...now, [d.date]: suggestedVisitTime(d) } : rest;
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
      <P>지금 {datesText([...on])}에 있어요. 더 가고 싶은 날을 모두 고르세요.</P>
      {!free.length && <P>남은 날에 모두 들어 있어요.</P>}
      {chips(here)}
      {!!elsewhere.length && (
        <>
          <Label>다른 도시에 있는 날</Label>
          {chips(elsewhere)}
        </>
      )}
      {dates.map((date) => (
        <TimeFields
          key={date}
          items={[
            {
              label: `${datesText([date])} 방문 시간`,
              value: picked[date],
              onChange: (time) => {
                setError("");
                setPicked((now) => ({ ...now, [date]: time }));
              },
            },
          ]}
        />
      ))}
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.danger, marginBottom: 8 }}>{error}</Text>
      )}
      <Action
        title={dates.length > 1 ? `${dates.length}일에 추가` : "이 날에 추가"}
        tone="primary"
        disabled={!dates.length}
        onPress={() => setError(onAdd(dates.map((date) => ({ date, time: picked[date] }))))}
      />
    </View>
  );
}
