// Stays by city: one row per city of the chapter, dates already filled from the city's nights.
// "＋ 숙소 찾기" opens a sheet with a hotel search; picking one and saving is the whole flow.
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Sheet } from "./sheet";
import { PlaceSearch } from "./placeSearch";
import { DateField } from "./tripFields";
import { Action, Field, Label, P } from "./ui";
import { addDays, nightKey, nightsBetween, tripOverview, type CityRow } from "./overview";
import { searchCities } from "./segments";
import { ui } from "./theme";
import type { Trip } from "./data";
import type { PlanningConditions, Stay } from "./planner";

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const span = (a: string, b: string) => `${md(a)}–${md(b)} · ${nightsBetween(a, b).length}박`;

// The first run of consecutive nights without a stay.
function firstRun(nights: string[]) {
  const run = nights.slice(0, 1);
  for (const n of nights.slice(1)) {
    if (n !== addDays(run[run.length - 1], 1)) break;
    run.push(n);
  }
  return run;
}

export function StaysByCity({
  trip,
  conditions: c,
  onSave,
  onToggleNight,
  openFor,
}: {
  openFor?: string; // a city's first day: open its stay sheet right away
  trip: Trip;
  conditions: PlanningConditions;
  onSave: (stays: Stay[]) => string; // returns an error message, or ""
  onToggleNight: (key: string) => void;
}) {
  const [draft, setDraft] = useState<{ stay: Stay; city: string; isNew: boolean }>();
  const [error, setError] = useState("");
  const { rows } = tripOverview({ ...trip, planning: c });
  const cities = rows.filter((r): r is CityRow => r.kind === "city");
  const allNights = cities.flatMap((r) => r.nights);
  const planned = cities.reduce((n, r) => n + r.nights.length - r.missingNights.length - r.skippedNights.length, 0);
  const skipped = cities.flatMap((r) => r.skippedNights);
  const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !openFor) return;
    opened.current = true;
    const row = cities.find((r) => r.segment.start === openFor && r.missingNights.length);
    if (row) openNew(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFor]);

  const openNew = (row: CityRow) => {
    const run = firstRun(row.missingNights);
    setError("");
    setDraft({
      city: row.segment.city,
      isNew: true,
      stay: { id: uid(), name: "", query: "", checkIn: run[0], checkOut: addDays(run[run.length - 1], 1), inTime: "15:00", outTime: "11:00" },
    });
  };
  // Same hotel again later in the trip (e.g. Sydney before and after Uluru).
  const earlier = (row: CityRow) =>
    cities
      .filter((r) => r !== row && r.segment.city === row.segment.city && r.segment.start < row.segment.start)
      .flatMap((r) => r.stays)
      .find((s) => s.name);
  const save = () => {
    if (!draft) return;
    const { stay } = draft;
    if (!stay.name.trim() || !stay.query.trim()) return setError("숙소를 검색해서 고르거나 이름과 주소를 입력해 주세요.");
    if (!stay.checkIn || !stay.checkOut || stay.checkOut <= stay.checkIn) return setError("체크아웃은 체크인 다음 날 이후로 골라 주세요.");
    const next = draft.isNew ? [...c.stays, stay] : c.stays.map((s) => (s.id === stay.id ? stay : s));
    const message = onSave(next);
    if (message) return setError(message);
    setDraft(undefined);
  };
  const remove = () => {
    if (!draft) return;
    const message = onSave(c.stays.filter((s) => s.id !== draft.stay.id));
    if (message) return setError(message);
    setDraft(undefined);
  };
  const change = (field: keyof Stay, value: string) => draft && setDraft({ ...draft, stay: { ...draft.stay, [field]: value } });

  return (
    <View>
      <Text style={styles.summary}>
        {allNights.length}박 중 {planned}박 정했어요
        {skipped.length ? ` · ${skipped.map(md).join(", ")} 밤은 숙소 없이` : ""}
      </Text>
      <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {cities.map((r) => (
          <View key={r.key} style={{ flex: Math.max(1, r.nights.length), flexDirection: "row", gap: 1 }}>
            {r.nights.map((n) => (
              <View
                key={n}
                style={[
                  styles.night,
                  r.missingNights.includes(n) ? null : r.skippedNights.includes(n) ? styles.nightSkip : styles.nightDone,
                ]}
              />
            ))}
          </View>
        ))}
      </View>
      <View style={styles.list}>
        {cities.map((row) => (
          <View key={row.key}>
            {row.stays.map((stay) => (
              <Pressable
                key={stay.id}
                accessibilityRole="button"
                accessibilityLabel={`${row.segment.city} 숙소 ${stay.name} 수정`}
                onPress={() => {
                  setError("");
                  setDraft({ stay, city: row.segment.city, isNew: false });
                }}
                style={styles.row}
              >
                <View style={styles.thumb}>
                  <Ionicons name="bed-outline" size={22} color={ui.ink} />
                </View>
                <View style={styles.body}>
                  <Text style={styles.meta}>
                    {row.segment.city} · {span(stay.checkIn, stay.checkOut)}
                  </Text>
                  <Text style={styles.name} numberOfLines={1}>
                    {stay.name || stay.query}
                  </Text>
                  <Text style={styles.detail}>
                    체크인 {stay.inTime} · 아웃 {stay.outTime}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={ui.muted} />
              </Pressable>
            ))}
            {!!row.missingNights.length && (
              <View style={styles.row}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${row.segment.city} 숙소 찾기`} onPress={() => openNew(row)} style={[styles.thumb, styles.thumbEmpty]}>
                  <Ionicons name="add" size={24} color={ui.blue} />
                </Pressable>
                <View style={styles.body}>
                  <Text style={styles.meta}>
                    {row.segment.city} · {span(firstRun(row.missingNights)[0], addDays(firstRun(row.missingNights).slice(-1)[0], 1))}
                  </Text>
                  <Text accessibilityRole="button" onPress={() => openNew(row)} style={[styles.name, { color: ui.blue }]}>
                    숙소 찾기
                  </Text>
                  {!!earlier(row) && (
                    <Text style={styles.detail}>
                      {earlier(row)!.name}에 다시 묵어요?{" "}
                      <Text
                        accessibilityRole="button"
                        style={styles.link}
                        onPress={() => {
                          const run = firstRun(row.missingNights);
                          const again = earlier(row)!;
                          const message = onSave([...c.stays, { ...again, id: uid(), checkIn: run[0], checkOut: addDays(run[run.length - 1], 1) }]);
                          setError(message);
                        }}
                      >
                        같은 숙소
                      </Text>
                    </Text>
                  )}
                  {row.missingNights.length === 1 && (
                    <Text accessibilityRole="button" onPress={() => onToggleNight(nightKey(row.missingNights[0]))} style={styles.quiet}>
                      {md(row.missingNights[0])} 밤은 숙소 없이 지내요
                    </Text>
                  )}
                </View>
              </View>
            )}
            {row.skippedNights.map((n) => (
              <View key={n} style={[styles.row, { minHeight: 52 }]}>
                <View style={styles.body}>
                  <Text style={styles.meta}>{md(n)} 밤</Text>
                  <Text style={styles.detail}>숙소 없이 지내요</Text>
                </View>
                <Text accessibilityRole="button" onPress={() => onToggleNight(nightKey(n))} style={styles.link}>
                  바꾸기
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
      {!!error && !draft && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Sheet visible={!!draft} title={draft ? `${draft.city} 숙소` : "숙소"} onClose={() => setDraft(undefined)}>
        {draft && (
          <View>
            <P>{span(draft.stay.checkIn, draft.stay.checkOut)}</P>
            <PlaceSearch
              city={draft.city}
              choices={searchCities(trip, draft.stay.checkIn)}
              name={draft.stay.name}
              onNameChange={(v) => change("name", v)}
              onSelect={(m) => setDraft({ ...draft, stay: { ...draft.stay, name: m.name, query: m.address } })}
            />
            <Field
              accessibilityLabel="숙소 주소"
              value={draft.stay.query}
              onChangeText={(v) => change("query", v)}
              placeholder="주소 · 검색에서 고르면 자동으로 채워져요"
              maxLength={300}
              style={{ marginTop: 10 }}
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
              <DateField label="체크인" value={draft.stay.checkIn} onChange={(v) => change("checkIn", v)} />
              <DateField label="체크아웃" value={draft.stay.checkOut} minimum={draft.stay.checkIn} onChange={(v) => change("checkOut", v)} />
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Label>체크인 시각</Label>
                <Field accessibilityLabel="체크인 시각" value={draft.stay.inTime} onChangeText={(v) => change("inTime", v)} maxLength={5} keyboardType="numbers-and-punctuation" />
              </View>
              <View style={{ flex: 1 }}>
                <Label>체크아웃 시각</Label>
                <Field accessibilityLabel="체크아웃 시각" value={draft.stay.outTime} onChangeText={(v) => change("outTime", v)} maxLength={5} keyboardType="numbers-and-punctuation" />
              </View>
            </View>
            {(
              [
                ["later", "도착일엔 관광 후 숙소로 가요", draft.stay.arrivalPreference === "later"],
                ["luggage", "체크인 전 짐 보관이 된다고 확인했어요", !!draft.stay.luggageDropConfirmed],
              ] as const
            ).map(([key, label, checked]) => (
              <Pressable
                key={key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() =>
                  setDraft({
                    ...draft,
                    stay:
                      key === "later"
                        ? { ...draft.stay, arrivalPreference: checked ? "auto" : "later" }
                        : { ...draft.stay, luggageDropConfirmed: !checked },
                  })
                }
                style={styles.check}
              >
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? ui.blue : ui.muted} />
                <Text style={{ fontSize: 16, color: ui.ink, flex: 1 }}>{label}</Text>
              </Pressable>
            ))}
            {!!error && (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            )}
            <Action title={`${draft.city} 숙소로 저장`} tone="primary" onPress={save} />
            {!draft.isNew && <Action title="이 숙소 지우기" tone="link" onPress={remove} />}
          </View>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { fontSize: 16, color: ui.muted, lineHeight: 22 },
  bar: { flexDirection: "row", gap: 2, height: 6, marginTop: 14, marginBottom: 8 },
  night: { flex: 1, borderRadius: 3, backgroundColor: ui.line },
  nightDone: { backgroundColor: ui.ink },
  nightSkip: { backgroundColor: "transparent", borderWidth: 1, borderColor: ui.line, borderStyle: "dashed" },
  list: { borderTopWidth: 1, borderColor: ui.line, marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: ui.line, minHeight: 72 },
  thumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: ui.subtle, alignItems: "center", justifyContent: "center" },
  thumbEmpty: { backgroundColor: ui.subtle },
  body: { flex: 1, minWidth: 0 },
  meta: { fontSize: 16, fontWeight: "600", color: ui.muted },
  name: { fontSize: 16, fontWeight: "600", color: ui.ink, marginTop: 1 },
  detail: { fontSize: 16, color: ui.muted, marginTop: 2, lineHeight: 22 },
  link: { color: ui.blue, fontWeight: "600", fontSize: 16 },
  quiet: { color: ui.muted, fontSize: 16, textDecorationLine: "underline", marginTop: 4 },
  check: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  error: { color: ui.danger, marginVertical: 10 },
});
