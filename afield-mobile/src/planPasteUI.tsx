// The sheet behind ··· → "복사한 일정 붙여넣기": read the clipboard, show what changes per day, then apply.
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { dateLabel } from "./data";
import type { Day, Entry, Trip } from "./data";
import { isCorrection, parsePlan, pastedShopping, pastePlan, type PastedPlan, type PastedShopping } from "./planPaste";
import { newPlaceShopping, type PlaceShoppingInput, type ShoppingItem } from "./shopping";
import { placeText } from "./placeText";
import { ui } from "./theme";
import { Tick } from "./tick";
import { Action } from "./ui";

export function PlanPaste({
  trip,
  shopping: saved = [],
  onApply,
}: {
  trip: Trip;
  /** The shopping list now, so a list pasted twice shows only what is new. */
  shopping?: ShoppingItem[];
  /** Saves the days (null: leave them alone) and what to buy; returns an error message, or "" when saved. */
  onApply: (days: Day[] | null, removed: Entry[], message: string, firstDate: string, buy: PlaceShoppingInput[]) => string;
}) {
  const [plan, setPlan] = useState<PastedPlan | null>(null);
  const [lists, setLists] = useState<PastedShopping[]>([]);
  const [typed, setTyped] = useState("");
  const [byHand, setByHand] = useState(false);
  const [replace, setReplace] = useState(true);
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  const result = useMemo(() => (plan ? pastePlan(trip, plan, { replace, now }) : null), [trip, plan, replace, now]);
  // What an earlier AI plan left on these days, whether or not it is ticked to go.
  const old = useMemo(
    () => (plan && !isCorrection(plan) ? pastePlan(trip, plan, { replace: true, now }).changes.reduce((n, c) => n + c.removed.length, 0) : 0),
    [trip, plan, now],
  );

  function read(raw: string) {
    const r = parsePlan(raw);
    if (!r.ok) return setError(r.message);
    setError("");
    setPlan(r.plan);
    setLists(r.shopping);
  }
  async function fromClipboard() {
    const raw = await Clipboard.getStringAsync().catch(() => "");
    if (!raw.trim()) {
      setByHand(true);
      return setError("복사한 내용을 읽지 못했어요. 아래 칸을 길게 눌러 붙여넣어 주세요.");
    }
    read(raw);
  }

  if (!plan || !result)
    return (
      <View style={{ gap: 14 }}>
        <Text style={styles.body}>일정 페이지에서 복사한 일정을 이 여행의 날짜에 맞춰 넣어요. 넣기 전에 바뀌는 내용을 먼저 보여드려요.</Text>
        <Action title="복사한 일정 불러오기" onPress={fromClipboard} />
        {byHand ? (
          <>
            <TextInput
              accessibilityLabel="복사한 일정 붙여넣는 칸"
              value={typed}
              onChangeText={setTyped}
              multiline
              autoCorrect={false}
              autoCapitalize="none"
              placeholder="여기를 길게 눌러 붙여넣기"
              placeholderTextColor={ui.muted}
              style={styles.input}
            />
            <Action title="이 내용으로 보기" secondary disabled={!typed.trim()} onPress={() => read(typed)} />
          </>
        ) : (
          <Action title="직접 붙여넣기" tone="link" onPress={() => setByHand(true)} />
        )}
        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      </View>
    );

  const correcting = isCorrection(plan);
  // In a correction a stop that only leaves counts too; one replaced by another is counted once.
  const total = result.changes.reduce((n, c) => {
    const put = c.added.length + c.moved.length;
    return n + (correcting ? Math.max(put, c.removed.length) : put);
  }, 0);
  const buy = newPlaceShopping(saved, pastedShopping(trip, lists), trip.id);
  const toBuy = buy.filter((x) => !x.bought).length;
  const places = [...new Set(buy.map((x) => x.place))];
  return (
    <View>
      {!!old && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: replace }}
          onPress={() => setReplace(!replace)}
          style={[styles.option, replace && { backgroundColor: ui.lemon, borderColor: ui.ink }]}
        >
          <Tick on={replace} />
          <Text style={[styles.body, { flex: 1, color: ui.ink }]}>예전에 AI가 넣은 {old}곳은 빼고 넣기</Text>
        </Pressable>
      )}
      {result.changes.map((c) => (
        <View key={c.date} style={styles.day}>
          <Text style={styles.date}>{dateLabel(c.date)}</Text>
          {!!c.added.length && <Text style={styles.line}>{c.added.length}곳 넣기</Text>}
          {!!c.added.length && <Text style={styles.body}>{c.added.map((e) => (c.slotted.includes(e.id) ? placeText(e.name) : `${e.time} ${placeText(e.name)}`)).join("\n")}</Text>}
          {!!c.moved.length && <Text style={styles.line}>{c.moved.length}곳 옮기기</Text>}
          {!!c.moved.length && (
            <Text style={styles.body}>{c.moved.map((m) => m.fromDate ? `${placeText(m.entry.name)}: ${dateLabel(m.fromDate)}에서 이날 ${m.entry.time}으로` : m.after ? `${placeText(m.entry.name)}: ${placeText(m.after)} 다음으로` : `${placeText(m.entry.name)}: ${m.from}에서 ${m.entry.time}으로`).join("\n")}</Text>
          )}
          {!!c.sent.length && <Text style={styles.body}>다른 날로 옮김: {c.sent.map((e) => placeText(e.name)).join(", ")}</Text>}
          {!!c.skipped.length && <Text style={styles.body}>직접 바꾼 곳이라 건드리지 않음: {c.skipped.map(placeText).join(", ")}</Text>}
          {!!c.already.length && <Text style={styles.body}>이미 있어서 안 넣음: {c.already.map(placeText).join(", ")}</Text>}
          {!!c.kept.length && <Text style={styles.body}>그대로 둠: {c.kept.map((e) => placeText(e.name)).join(", ")}</Text>}
          {!!c.removed.length && <Text style={styles.body}>뺌: {c.removed.map((e) => placeText(e.name)).join(", ")}</Text>}
        </View>
      ))}
      {!!buy.length && (
        <View style={styles.day}>
          <Text style={styles.date}>살 것 {toBuy}개</Text>
          <Text style={styles.body}>일정의 장소를 펼치면 체크 목록으로 보여요. 쇼핑 리스트에도 담겨요.</Text>
          <Text style={styles.body}>{places.map((p) => `${p ? placeText(p) : "어디서든"} ${buy.filter((x) => x.place === p).length}개`).join("\n")}</Text>
        </View>
      )}
      {!!result.outside.length && (
        <Text style={[styles.error, { marginBottom: 14 }]}>이 여행에 없는 날짜는 넣지 않아요: {result.outside.map(dateLabel).join(", ")}</Text>
      )}
      {!!error && <Text accessibilityLiveRegion="polite" style={[styles.error, { marginBottom: 14 }]}>{error}</Text>}
      <Action
        title={!total && buy.length ? `살 것 ${buy.length}개 담기` : !total && lists.length ? "이미 모두 담았어요" : total ? (correcting ? `${total}곳 바꾸기` : `일정에 ${total}곳 넣기`) : correcting ? "바꿀 곳이 없어요" : "넣을 곳이 없어요"}
        disabled={!total && !buy.length}
        onPress={() => setError(onApply(total ? result.days : null, result.removed, correcting ? `일정에서 ${total}곳을 바꿨어요.` : `일정에 ${total}곳을 넣었어요.`, total ? result.changes[0].date : "", buy))}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  body: { fontSize: 16, lineHeight: 24, color: ui.muted },
  error: { fontSize: 16, lineHeight: 24, color: ui.danger },
  input: { minHeight: 120, maxHeight: 200, borderWidth: 1, borderColor: ui.line, borderRadius: 12, padding: 14, fontSize: 16, color: ui.ink, textAlignVertical: "top" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface, marginBottom: 18 },
  day: { borderBottomWidth: 1, borderColor: ui.line, paddingBottom: 16, marginBottom: 16, gap: 6 },
  date: { fontSize: 18, fontWeight: "700", color: ui.ink },
  line: { fontSize: 16, fontWeight: "600", color: ui.ink },
});
