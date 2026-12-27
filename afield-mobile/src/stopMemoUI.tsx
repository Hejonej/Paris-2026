// Writing a stop's memo without leaving the schedule.
import React, { useState } from "react";
import { Pressable, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Action, Field } from "./ui";
import { ui } from "./theme";
import type { StopMemo } from "./entryPlace";

/** The memo as it reads on the schedule; without text, the place to start one. Tapping opens the editor. */
export function MemoLine({ label, text, onPress }: { label: string; text?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ flexDirection: "row", gap: 6, alignItems: "flex-start", minHeight: 44, paddingVertical: 11 }}
    >
      <Ionicons name="create-outline" size={16} color={text ? ui.ink : ui.muted} style={{ marginTop: 3 }} />
      <Text numberOfLines={8} style={{ flex: 1, fontSize: 16, lineHeight: 22, color: text ? ui.ink : ui.muted }}>
        {text || "메모 쓰기"}
      </Text>
    </Pressable>
  );
}

export function MemoEditor({ memo, draft, onDraft, onSave }: {
  memo: StopMemo;
  /** Words typed before the sheet was closed without saving. */
  draft?: string;
  onDraft: (text: string) => void;
  onSave: (text: string) => string;
}) {
  const [text, setText] = useState(draft ?? memo.text);
  const [problem, setProblem] = useState("");
  return (
    <>
      <Field
        accessibilityLabel="일정 메모"
        placeholder="예: 친구 추천, 2층 창가, 해 질 때 가기"
        value={text}
        onChangeText={(v) => {
          setText(v);
          onDraft(v);
        }}
        multiline
        autoFocus
        // A longer line written before this limit existed must not be cut on opening.
        maxLength={Math.max(memo.max, memo.text.length)}
        style={{ minHeight: 110, maxHeight: 220, textAlignVertical: "top" }}
      />
      {!!memo.placeId && (
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginBottom: 12 }}>
          가고 싶은 곳에 있는 이 장소에도 같은 메모가 보여요.
        </Text>
      )}
      {!!problem && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: "#A23C2B", marginBottom: 12 }}>
          {problem}
        </Text>
      )}
      <Action title="메모 저장" tone="primary" disabled={text.trim() === memo.text.trim()} onPress={() => setProblem(onSave(text))} />
    </>
  );
}
