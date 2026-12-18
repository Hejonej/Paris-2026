import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import type { Trip } from "./data";
import type { PlanDraft } from "./planner";
import { askPlanChat, type ChatTurn } from "./planChat";
import { Field, s } from "./ui";
import { ui } from "./theme";

const EXAMPLES = [
  "19일엔 도착해서 호텔 체크인하고 맛있는 브런치 먹고 싶어",
  "둘째 날 저녁은 바다 보이는 곳으로 바꿔줘",
  "오후 일정을 좀 느긋하게 해줘",
];

/** Chat box on the proposal review: small requests change only the parts they mention. */
export function PlanChat({
  trip,
  draft,
  selected,
  onChange,
}: {
  trip: Trip;
  draft: PlanDraft;
  selected: string[];
  onChange: (draft: PlanDraft, selected: string[]) => boolean;
}) {
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<{ draft: PlanDraft; selected: string[] }[]>([]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function send(message = text) {
    const m = message.trim();
    if (!m || busy) return;
    setBusy(true);
    setError("");
    setText("");
    const before = { draft, selected };
    setHistory((h) => [...h, { role: "user", text: m }]);
    controller.current = new AbortController();
    try {
      const r = await askPlanChat(trip, draft, selected, m, history, controller.current.signal);
      const saved = r.changes.length ? onChange(r.draft, r.selected) : true;
      if (r.changes.length && saved) setUndo((u) => [...u.slice(-9), before]);
      setHistory((h) => [
        ...h,
        {
          role: "assistant",
          text: saved
            ? r.reply
            : "바꾼 내용을 저장하지 못했어요. 일정이나 조건이 바뀌었는지 확인해 주세요.",
          changes: saved ? r.changes : [],
        },
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI와 연결하지 못했어요.");
      setText(m);
      setHistory((h) => h.slice(0, -1));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      style={{
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderColor: ui.line,
        marginBottom: 20,
      }}
    >
      <Text style={s.title}>대화로 고치기</Text>
      <Text style={{ fontSize: 14, lineHeight: 21, color: ui.muted, marginTop: 4 }}>
        바꾸고 싶은 부분만 편하게 말해 주세요. 나머지 일정은 그대로 둬요.
      </Text>
      {!history.length && (
        <View style={{ marginTop: 10, gap: 6 }}>
          {EXAMPLES.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              onPress={() => setText(e)}
              style={{ minHeight: 36, justifyContent: "center" }}
            >
              <Text style={{ fontSize: 14, color: ui.blue }}>“{e}”</Text>
            </Pressable>
          ))}
        </View>
      )}
      {history.map((t, i) => (
        <View
          key={i}
          style={{
            marginTop: 10,
            alignSelf: t.role === "user" ? "flex-end" : "flex-start",
            maxWidth: "88%",
            backgroundColor: t.role === "user" ? ui.blueSoft : ui.subtle,
            borderRadius: 10,
            paddingVertical: 8,
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ fontSize: 15, lineHeight: 22, color: ui.ink }}>{t.text}</Text>
          {t.changes?.map((c, j) => (
            <Text key={j} style={{ fontSize: 13, lineHeight: 20, color: ui.muted, marginTop: 4 }}>
              · {c}
            </Text>
          ))}
        </View>
      ))}
      {busy && (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 10 }}>
          <ActivityIndicator color={ui.blue} />
          <Text style={{ fontSize: 14, color: ui.muted }}>
            일정을 살펴보고 고치는 중이에요. 새 장소를 찾으면 조금 걸려요.
          </Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 14, color: ui.danger, marginTop: 10 }}>
          {error}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", marginTop: 12 }}>
        <Field
          value={text}
          onChangeText={setText}
          placeholder="예: 19일 점심은 브런치 맛집으로"
          multiline
          editable={!busy}
          accessibilityLabel="일정 고칠 내용 입력"
          style={{ flex: 1, minHeight: 48, maxHeight: 120, marginBottom: 0 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="보내기"
          accessibilityState={{ disabled: busy || !text.trim() }}
          disabled={busy || !text.trim()}
          onPress={() => send()}
          style={{
            minHeight: 48,
            paddingHorizontal: 16,
            borderRadius: 10,
            justifyContent: "center",
            backgroundColor: busy || !text.trim() ? ui.line : ui.ink,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "600" }}>보내기</Text>
        </Pressable>
      </View>
      {!!undo.length && !busy && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const last = undo[undo.length - 1];
            if (onChange(last.draft, last.selected)) {
              setUndo((u) => u.slice(0, -1));
              setHistory((h) => [...h, { role: "assistant", text: "방금 바꾼 걸 되돌렸어요." }]);
            }
          }}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text style={{ fontSize: 14, color: ui.blue }}>방금 바꾼 것 되돌리기</Text>
        </Pressable>
      )}
    </View>
  );
}
