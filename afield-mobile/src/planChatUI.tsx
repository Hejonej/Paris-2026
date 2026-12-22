import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, ScrollView } from "react-native";
import type { Trip } from "./data";
import type { PlanDraft } from "./planner";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { askPlanChat, type ChatTurn } from "./planChat";
import { Field, s } from "./ui";
import { ui } from "./theme";

const EXAMPLES = [
  "19일엔 도착해서 호텔 체크인하고 맛있는 브런치 먹고 싶어",
  "둘째 날 저녁은 바다 보이는 곳으로 바꿔줘",
  "오후 일정을 좀 느긋하게 해줘",
];

export type ChatAnswer = {
  reply: string;
  changes: string[];
  saved: boolean;
  offer?: ChatTurn["offer"];
};

const HISTORY_PREFIX = "afield:chat:v1:";
const HISTORY_MAX = 60;
function validTurns(x: unknown): ChatTurn[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter(
      (t) =>
        t &&
        (t.role === "user" || t.role === "assistant") &&
        typeof t.text === "string" &&
        (t.changes === undefined ||
          (Array.isArray(t.changes) && t.changes.every((c: unknown) => typeof c === "string"))),
    )
    .slice(-HISTORY_MAX);
}

function Bubble({ turn, onPress }: { turn: ChatTurn; onPress?: () => void }) {
  const mine = turn.role === "user";
  const content = (
    <>
      <Text style={{ fontSize: 16, lineHeight: 22, color: mine ? "#FFFFFF" : ui.ink }}>
        {turn.text}
      </Text>
      {turn.changes?.map((c, j) => (
        <Text key={j} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 4 }}>
          · {c}
        </Text>
      ))}
    </>
  );
  const style = {
    marginTop: 8,
    alignSelf: mine ? ("flex-end" as const) : ("flex-start" as const),
    maxWidth: "84%" as const,
    backgroundColor: mine ? ui.blue : ui.subtle,
    borderRadius: 18,
    borderBottomRightRadius: mine ? 6 : 18,
    borderBottomLeftRadius: mine ? 18 : 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
  };
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`예시: ${turn.text}`}
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.6 : 0.85 }]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={style}>{content}</View>
  );
}

/** Chat box: small requests change only the parts they mention. */
export function ChatBox({
  ask,
  onUndo,
  examples = EXAMPLES,
  title = "대화로 고치기",
  hint = "바꾸고 싶은 부분만 편하게 말해 주세요. 나머지 일정은 그대로 둬요.",
  framed = true,
  pinned = false,
  storageKey,
}: {
  ask: (message: string, history: ChatTurn[], signal: AbortSignal) => Promise<ChatAnswer>;
  onUndo?: () => boolean;
  examples?: string[];
  title?: string;
  hint?: string;
  framed?: boolean;
  /** Fill the parent: messages scroll, the input stays at the bottom (above the keyboard). */
  pinned?: boolean;
  /** Keep the conversation on this device under this key, so closing the chat doesn't lose it. */
  storageKey?: string;
}) {
  const scroll = useRef<ScrollView>(null);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [loaded, setLoaded] = useState(!storageKey);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [undoCount, setUndoCount] = useState(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!storageKey) return;
    let live = true;
    Promise.resolve()
      .then(() => AsyncStorage.getItem(HISTORY_PREFIX + storageKey))
      .then((raw) => {
        if (live && raw) setHistory(validTurns(JSON.parse(raw)));
      })
      .catch(() => {})
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [storageKey]);
  useEffect(() => {
    if (!storageKey || !loaded) return;
    const key = HISTORY_PREFIX + storageKey;
    Promise.resolve()
      .then(() => AsyncStorage.setItem(key, JSON.stringify(history.slice(-HISTORY_MAX))))
      .catch(() => {});
  }, [history, loaded, storageKey]);
  async function send(message = text) {
    const m = message.trim();
    if (!m || busy) return;
    setBusy(true);
    setError("");
    setText("");
    setHistory((h) => [...h, { role: "user", text: m }]);
    controller.current = new AbortController();
    try {
      const r = await ask(m, history, controller.current.signal);
      if (r.changes.length && r.saved) setUndoCount((n) => n + 1);
      setHistory((h) => [
        ...h,
        {
          role: "assistant",
          text: r.saved
            ? r.reply
            : "바꾼 내용을 저장하지 못했어요. 그 사이 일정이 바뀌었는지 확인하고 다시 말해 주세요.",
          changes: r.saved ? r.changes : [],
          ...(r.saved && r.offer ? { offer: r.offer } : {}),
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
  const messages = (
    <>
      {!!title && <Text style={s.title}>{title}</Text>}
      <Bubble turn={{ role: "assistant", text: hint }} />
      {loaded && !history.length && (
        <>
          <Bubble turn={{ role: "assistant", text: "이런 식으로 말하면 돼요. 눌러서 써 보세요." }} />
          {examples.map((e) => (
            <Bubble key={e} turn={{ role: "user", text: e }} onPress={() => setText(e)} />
          ))}
        </>
      )}
      {history.map((t, i) => (
        <Bubble key={i} turn={t} />
      ))}
      {!busy && !!history.length && !!history[history.length - 1].offer && (
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {["네, 동선대로 다시 배치해줘", "아니요, 그대로 둘게"].map((q) => (
            <Pressable
              key={q}
              accessibilityRole="button"
              onPress={() => send(q)}
              style={{
                marginTop: 8,
                minHeight: 40,
                justifyContent: "center",
                borderWidth: 1,
                borderColor: ui.blue,
                borderRadius: 18,
                paddingHorizontal: 14,
              }}
            >
              <Text style={{ fontSize: 16, color: ui.blue }}>{q}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {busy && (
        <View
          style={{
            marginTop: 8,
            alignSelf: "flex-start",
            flexDirection: "row",
            gap: 8,
            alignItems: "center",
            backgroundColor: ui.subtle,
            borderRadius: 18,
            borderBottomLeftRadius: 6,
            paddingVertical: 9,
            paddingHorizontal: 14,
            maxWidth: "84%",
          }}
        >
          <ActivityIndicator color={ui.blue} />
          <Text style={{ fontSize: 16, color: ui.muted, flexShrink: 1 }}>
            일정을 살펴보는 중이에요. 새 장소를 찾으면 조금 걸려요.
          </Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger, marginTop: 10 }}>
          {error}
        </Text>
      )}
      {!!history.length && !busy && (
        <View style={{ flexDirection: "row", gap: 16, marginTop: 6 }}>
          {undoCount > 0 && !!onUndo && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (onUndo()) {
                  setUndoCount((n) => n - 1);
                  setHistory((h) => [...h, { role: "assistant", text: "방금 바꾼 걸 되돌렸어요." }]);
                }
              }}
              style={{ minHeight: 40, justifyContent: "center" }}
            >
              <Text style={{ fontSize: 16, color: ui.blue }}>방금 바꾼 것 되돌리기</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setHistory([]);
              setUndoCount(0);
            }}
            style={{ minHeight: 40, justifyContent: "center" }}
          >
            <Text style={{ fontSize: 16, color: ui.muted }}>대화 지우기</Text>
          </Pressable>
        </View>
      )}
    </>
  );
  return (
    <View
      style={
        pinned
          ? { flex: 1 }
          : framed
            ? { paddingVertical: 16, borderBottomWidth: 1, borderColor: ui.line, marginBottom: 20 }
            : undefined
      }
    >
      {pinned ? (
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingBottom: 8 }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          {messages}
        </ScrollView>
      ) : (
        messages
      )}
      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", marginTop: 12 }}>
        <Field
          value={text}
          onChangeText={setText}
          placeholder="예: 19일 점심은 브런치 맛집으로"
          multiline
          doneBar={false}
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
          <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "600" }}>보내기</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Proposal review: edits the draft only. */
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
  const latest = useRef({ draft, selected });
  latest.current = { draft, selected };
  const stack = useRef<{ draft: PlanDraft; selected: string[] }[]>([]);
  return (
    <ChatBox
      storageKey={`plan:${trip.id}:${draft.id}`}
      ask={async (message, history, signal) => {
        const before = latest.current;
        const r = await askPlanChat(trip, before.draft, before.selected, message, history, signal);
        const saved = r.changes.length ? onChange(r.draft, r.selected) : true;
        if (saved && r.changes.length) stack.current = [...stack.current.slice(-9), before];
        return { reply: r.reply, changes: r.changes, saved };
      }}
      onUndo={() => {
        const last = stack.current[stack.current.length - 1];
        if (!last || !onChange(last.draft, last.selected)) return false;
        stack.current = stack.current.slice(0, -1);
        return true;
      }}
    />
  );
}
