import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { dateLabel } from "./data";
import { PLACE_HOURS_KEY, createPlaceHours, hoursOn, hoursProblem, openNow, placeToday, weekAhead } from "./placeHours";
import type { DayHours, HoursState, HoursTarget, PlaceHours } from "./placeHours";
import { ui } from "./theme";

const HOURS_URL = "https://afield-claude-ai.luckyjungheywon.workers.dev/hours";
const hours = createPlaceHours({
  ask: async (body, signal) => {
    const r = await fetch(HOURS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!r.ok) throw Error("hours " + r.status);
    return r.json();
  },
  read: () => AsyncStorage.getItem(PLACE_HOURS_KEY),
  write: (raw) => AsyncStorage.setItem(PLACE_HOURS_KEY, raw),
});
const loaded = (s: HoursState): PlaceHours | undefined => (s && typeof s === "object" ? s : undefined);
const useHours = (target?: HoursTarget) => useSyncExternalStore(hours.subscribe, () => (target ? hours.get(target) : undefined));

/** Asks for the hours of a short list (a day's stops), once it has stayed on screen for a moment. */
export function useHoursList(targets: HoursTarget[]) {
  const key = targets.map((t) => t.query).join("\n");
  // On focus too, so a day that failed offline is asked again; what is known is not.
  useFocusEffect(
    useCallback(() => {
      if (!key) return;
      const timer = setTimeout(() => void hours.show(targets), 600);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]),
  );
}

const extra = (day: DayHours) =>
  day.special ? "연휴·특별 영업시간" : day.holidayUnsure ? "연휴라 실제와 다를 수 있어요" : day.usual && day.kind !== "unknown" ? "평소 시간이에요" : "";

/** One line under a stop: the hours that day, or why the stop does not fit them. Nothing until known. */
export function StopHours({ target, date, when }: { target?: HoursTarget; date: string; when?: string }) {
  const h = loaded(useHours(target));
  if (!h) return null;
  const day = hoursOn(h, date);
  if (day.kind === "unknown") return null;
  const problem = when ? hoursProblem(day, when) : day.kind === "closed" ? hoursProblem(day, "") : "";
  const text = day.kind === "closed" ? problem : [`영업 ${day.text}`, problem].filter(Boolean).join(" · ");
  const note = extra(day);
  const color = problem ? ui.danger : ui.muted;
  return (
    <View style={st.stop}>
      <Ionicons name={problem ? "alert-circle-outline" : "time-outline"} size={16} color={color} style={{ marginTop: 3 }} />
      <Text style={[st.line, { flex: 1, color, fontWeight: problem ? "600" : "400" }]}>
        {text}
        {!!note && <Text style={{ color: ui.muted, fontWeight: "400" }}>{` · ${note}`}</Text>}
      </Text>
    </View>
  );
}

/** Google asks for its name near its content. Shown only when some of these hours are on screen. */
export function HoursSource({ targets }: { targets: HoursTarget[] }) {
  const any = useSyncExternalStore(hours.subscribe, () => targets.some((t) => !!loaded(hours.get(t))));
  return any ? <Text style={st.source}>영업시간 Google Maps</Text> : null;
}

const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
  return !x || !y || x.includes(y) || y.includes(x);
};

/** Opening hours on a place page: the planned day (or today) first, the coming week behind a tap. */
export function PlaceHoursBlock({ target, name, date }: { target?: HoursTarget; name: string; date?: string }) {
  const state = useHours(target);
  const [week, setWeek] = useState(false);
  const query = target?.query;
  useEffect(() => {
    if (target) void hours.open(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  const h = loaded(state);
  if (!h)
    return (
      <Text style={[st.value, { color: ui.muted }]}>
        {!target
          ? "주소를 확인하면 볼 수 있어요"
          : state === "none"
            ? "구글에서 이 장소를 찾지 못했어요"
            : state === "error"
              ? "지금은 불러오지 못했어요"
              : state === "limit"
                ? "이번 달 무료 조회를 다 썼어요"
                : "불러오는 중…"}
      </Text>
    );
  const today = placeToday(h);
  const shown = date && date >= today ? date : today;
  const day = hoursOn(h, shown);
  const note = extra(day);
  const now = shown === today ? openNow(h) : "";
  if (day.kind === "unknown") return <Text style={[st.value, { color: ui.muted }]}>구글에 영업시간이 없어요</Text>;
  return (
    <View>
      <Text style={[st.value, { fontWeight: "700" }, day.kind === "closed" && { color: ui.danger }]}>{day.text}</Text>
      <Text style={st.line}>{[shown === today ? `오늘 ${dateLabel(shown)}` : dateLabel(shown), note].filter(Boolean).join(" · ")}</Text>
      {!!now && day.kind !== "closed" && <Text style={st.line}>{now}</Text>}
      {!same(name, h.name) && <Text style={st.line}>{`구글 지도 이름: ${h.name}`}</Text>}
      {(h.dated || h.week) && !h.business.startsWith("CLOSED") && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: week }}
          onPress={() => setWeek(!week)}
          style={st.toggle}
        >
          <Text style={st.toggleText}>7일 영업시간</Text>
          <Ionicons name={week ? "chevron-up" : "chevron-down"} size={16} color={ui.ink} />
        </Pressable>
      )}
      {week &&
        weekAhead(h).map((d) => {
          const w = hoursOn(h, d);
          const more = w.special || w.holidayUnsure ? extra(w) : "";
          return (
            <View key={d} style={{ marginBottom: 8 }}>
              <Text style={[st.line, { color: ui.ink }]}>{`${dateLabel(d)}  ${w.text}`}</Text>
              {!!more && <Text style={st.line}>{more}</Text>}
            </View>
          );
        })}
      <Text style={st.source}>Google Maps</Text>
    </View>
  );
}

const st = StyleSheet.create({
  stop: { flexDirection: "row", alignItems: "flex-start", gap: 6, paddingVertical: 3 },
  line: { fontSize: 16, lineHeight: 22, color: ui.muted },
  value: { fontSize: 16, lineHeight: 24, color: ui.ink },
  source: { fontSize: 16, lineHeight: 22, color: ui.muted, marginVertical: 4 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" },
  toggleText: { fontSize: 16, fontWeight: "600", color: ui.ink },
});
