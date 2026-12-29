// The "못 가게 됐어요" sheet: pick what to do instead, see exactly what changes, then confirm.
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { type CantGoOption, type LatLng, type Leg, canFallThrough, cantGoOptions, km, standIns } from "./cantGo";
import type { Trip } from "./data";
import { pinnedTime } from "./dayReorder";
import { formatSeconds } from "./duration";
import { liveLeg, locatePlaces } from "./liveRoutes";
import { pickLock } from "./manualEditing";
import { dayBase, localToday } from "./planner";
import { placeText } from "./placeText";
import { StopHours, HoursSource, useHoursList } from "./placeHoursUI";
import { photoTarget } from "./placePhotos";
import { entryLocation, mapName, placePageUrl } from "./routing";
import { openMap } from "./openMap";
import { citiesOn } from "./segments";
import { ui } from "./theme";
import { whenLabel } from "./timeOfDay";
import { Action } from "./ui";

const LOOKUP_MS = 8000;

export function CantGo({
  trip,
  date,
  entryId,
  onApply,
  onChat,
  onSpread,
}: {
  trip: Trip;
  date: string;
  /** "" asks which stop first. */
  entryId: string;
  /** Saves the option; returns the problem, or "". */
  onApply: (option: CantGoOption, message: string) => string;
  onChat: () => void;
  onSpread: (entryId: string) => void;
}) {
  const [picked, setPicked] = useState(entryId);
  const day = trip.days.find((d) => d.date === date);
  const stops = day?.items.filter((e) => canFallThrough(trip, date, e)) || [];
  const lost = stops.find((e) => e.id === picked);
  if (!day || !stops.length) return <Text style={st.body}>이 날에는 바꿀 장소가 없어요.</Text>;
  if (!lost)
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={st.question}>어디를 바꿀까요?</Text>
        {stops.map((e) => (
          <Pressable key={e.id} accessibilityRole="button" onPress={() => setPicked(e.id)} style={st.stop}>
            <Text style={st.stopName} numberOfLines={2}>{placeText(e.name)}</Text>
            <Text style={st.muted}>{whenLabel(trip, date, e)}</Text>
            <Ionicons name="chevron-forward" size={18} color={ui.muted} />
          </Pressable>
        ))}
      </ScrollView>
    );
  return <Choices key={lost.id} trip={trip} date={date} entryId={lost.id} onApply={onApply} onChat={onChat} onSpread={onSpread} />;
}

function Choices({
  trip,
  date,
  entryId,
  onApply,
  onChat,
  onSpread,
}: {
  trip: Trip;
  date: string;
  entryId: string;
  onApply: (option: CantGoOption, message: string) => string;
  onChat: () => void;
  onSpread: (entryId: string) => void;
}) {
  const day = trip.days.find((d) => d.date === date)!;
  const lost = day.items.find((e) => e.id === entryId)!;
  const [coords, setCoords] = useState<Map<string, LatLng>>(new Map());
  const [looking, setLooking] = useState(true);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const base = trip.planning ? dayBase(trip, trip.planning, date) : undefined;
    const queries = [
      ...trip.days.filter((d) => d.date >= date).flatMap((d) => d.items.map((e) => entryLocation(e)?.query)),
      base?.startsFrom?.query,
      base?.destination?.query,
      ...standIns(trip, date, lost).map((p) => p.query),
    ].filter((q): q is string => !!q);
    let open = true;
    // On a slow connection, show what can be done without distances instead of waiting.
    const timer = setTimeout(() => controller.abort(), LOOKUP_MS);
    locatePlaces(queries, controller.signal)
      .then((found) => open && setCoords(found))
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        if (open) setLooking(false);
      });
    return () => {
      open = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [entryId]);
  const options = useMemo(() => {
    const all = cantGoOptions(trip, date, entryId, (q) => coords.get(q));
    return looking ? all.filter((o) => o.kind !== "swap") : all;
  }, [trip, date, entryId, coords, looking]);
  const option = options.find((o) => o.id === choice) || (looking ? undefined : options[0]);
  // Stand-ins are confirmed places, so their hours can be shown before one is picked.
  const hoursOf = (o: CantGoOption) => (o.place ? photoTarget({ ...o.place, address: o.place.query }, true) : undefined);
  const swapHours = options.map(hoursOf).filter((t) => !!t);
  useHoursList(swapHours);
  const swaps = options.some((o) => o.kind === "swap");
  const canSpread =
    trip.days.some((d) => d.date > date && d.date > localToday()) && !!entryLocation(lost) && !pickLock(trip, date, lost);
  function apply() {
    if (!option) return;
    const name = placeText(lost.name);
    const message =
      option.kind === "swap"
        ? `일정을 바꿨어요 · ${placeText(option.place!.name)}`
        : option.kind === "move"
          ? `${name}, 다른 날로 옮겼어요.`
          : `${name}, 일정에서 뺐어요.`;
    setError(onApply(option, message));
  }
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
        <Text style={st.lost}>{placeText(lost.name)}</Text>
        <Text style={st.muted}>{whenLabel(trip, date, lost)}</Text>
        {pinnedTime(trip, date, lost) && (
          <Text style={[st.body, { marginTop: 8 }]}>예약 취소는 앱이 대신 하지 않아요. 예약한 곳에 직접 취소해 주세요.</Text>
        )}
        <Text style={st.question}>이렇게 바꿔 볼까요?</Text>
        {looking && (
          <View accessibilityLiveRegion="polite" style={st.looking}>
            <ActivityIndicator color={ui.ink} />
            <Text style={st.body}>저장한 곳 중 가까운 곳을 찾고 있어요.</Text>
          </View>
        )}
        {!looking && !swaps && (
          <Text style={[st.body, { marginBottom: 10 }]}>저장한 곳 중에는 근처에서 대신 갈 만한 곳을 찾지 못했어요.</Text>
        )}
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {options.map((o) => {
            const on = o.id === option?.id;
            return (
              <Pressable
                key={o.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${o.title}, ${o.detail}`}
                onPress={() => {
                  setChoice(o.id);
                  setError("");
                }}
                style={[st.option, on && { backgroundColor: ui.lemon, borderColor: ui.ink }]}
              >
                <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={on ? ui.ink : ui.muted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.optionTitle}>{o.title}</Text>
                  <Text style={st.muted}>{o.detail}</Text>
                  <StopHours target={hoursOf(o)} date={date} when={whenLabel(trip, date, lost)} />
                </View>
              </Pressable>
            );
          })}
        </View>
        {option && <Summary option={option} coords={coords} />}
        {option?.place && (
          <View style={{ marginTop: 10 }}>
            <HoursSource targets={swapHours} />
            <Text style={st.body}>가기 전에 지금 여는지 지도에서 한 번 더 봐 주세요.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${placeText(option.place.name)} ${mapName(option.place.query, citiesOn(trip, date))}에서 보기`}
              onPress={() => openMap(placePageUrl(option.place!, citiesOn(trip, date))).catch(() => setError("지도를 열지 못했어요."))}
              style={st.link}
            >
              <Text style={st.linkText}>{`${mapName(option.place.query, citiesOn(trip, date))}에서 보기 ↗`}</Text>
            </Pressable>
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={onChat} style={[st.link, { marginTop: 8 }]}>
          <Text style={st.linkText}>원하는 게 없으면 말로 고치기 ›</Text>
        </Pressable>
        {canSpread && (
          <Pressable accessibilityRole="button" onPress={() => onSpread(entryId)} style={st.link}>
            <Text style={st.linkText}>AI로 남은 날짜에 다시 넣기 ›</Text>
          </Pressable>
        )}
      </ScrollView>
      {!!error && <Text accessibilityRole="alert" style={[st.body, { color: ui.danger }]}>{error}</Text>}
      <Action title="이대로 바꾸기" tone="primary" disabled={!option} onPress={apply} />
    </View>
  );
}

function Summary({ option, coords }: { option: CantGoOption; coords: Map<string, LatLng> }) {
  const travel = useTravel(option, coords);
  const rows: [string, React.ComponentProps<typeof Ionicons>["name"], string[]][] = [
    ["빠짐", "remove", option.summary.out],
    ["추가", "add", option.summary.in],
    ["변경", "swap-horizontal", [...option.summary.change, ...(travel ? [travel] : [])]],
  ];
  return (
    <View style={st.summary} accessibilityLabel="바뀌는 것">
      <Text style={st.summaryTitle}>바뀌는 것</Text>
      {rows
        .filter(([, , list]) => list.length)
        .map(([label, icon, list]) => (
          <View key={label} style={st.summaryRow}>
            <Ionicons name={icon} size={18} color={ui.ink} style={{ marginTop: 3 }} />
            <Text style={st.summaryLabel}>{label}</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              {list.map((t) => (
                <Text key={t} style={st.summaryText}>{t}</Text>
              ))}
            </View>
          </View>
        ))}
    </View>
  );
}

/** "앞뒤 이동 42분 → 28분" from the map, or straight-line distance when it cannot be looked up. */
function useTravel(option: CantGoOption, coords: Map<string, LatLng>) {
  const [text, setText] = useState("");
  const { before, after } = option.legs;
  useEffect(() => {
    if (!before.length && !after.length) return setText("");
    const controller = new AbortController();
    setText("앞뒤 이동 시간 확인 중…");
    const total = async (legs: Leg[]) => {
      let sum = 0;
      for (const l of legs) sum += (await liveLeg(l.from, l.to, l.mode, controller.signal, l.departAt)).durationSeconds;
      return sum;
    };
    (async () => {
      const [a, b] = [await total(before), await total(after)];
      return `앞뒤 이동 ${formatSeconds(a)} → ${formatSeconds(b)}`;
    })()
      .catch(() => {
        const straight = (legs: Leg[]) => legs.reduce((n, l) => n + km(coords.get(l.from), coords.get(l.to)), 0);
        const [a, b] = [straight(before), straight(after)];
        return Number.isFinite(a) && Number.isFinite(b)
          ? `앞뒤 이동 직선 ${a.toFixed(1)}km → ${b.toFixed(1)}km (시간 미확인)`
          : "앞뒤 이동 시간은 확인하지 못했어요";
      })
      .then((t) => !controller.signal.aborted && setText(t));
    return () => controller.abort();
  }, [JSON.stringify([before, after])]);
  return text;
}

const st = StyleSheet.create({
  lost: { fontSize: 21, lineHeight: 28, fontWeight: "800", color: ui.ink },
  question: { fontSize: 18, lineHeight: 25, fontWeight: "700", color: ui.ink, marginTop: 20, marginBottom: 10 },
  body: { fontSize: 16, lineHeight: 23, color: ui.muted, flexShrink: 1 },
  muted: { fontSize: 16, lineHeight: 22, color: ui.muted },
  looking: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, marginBottom: 6 },
  stop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: ui.line,
  },
  stopName: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  optionTitle: { fontSize: 17, lineHeight: 24, fontWeight: "700", color: ui.ink },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  summary: { marginTop: 16, padding: 14, borderRadius: 12, backgroundColor: ui.subtle, gap: 8 },
  summaryTitle: { fontSize: 16, fontWeight: "700", color: ui.ink },
  summaryRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  summaryLabel: { fontSize: 16, lineHeight: 23, fontWeight: "700", color: ui.ink, width: 36 },
  summaryText: { fontSize: 16, lineHeight: 23, color: ui.ink },
});
