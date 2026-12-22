import React, { useState } from "react";
import { Text, View } from "react-native";
import { Chip } from "./inboxUI";
import { CHAPTERS } from "./placeBook";
import type { ChapterId } from "./placeBook";
import { Action } from "./ui";
import { ui } from "./theme";

/** Which 종류 a saved place belongs to; several at once is fine (a bakery-café). */
export function KindPicker({
  kinds,
  picked,
  onPick,
}: {
  kinds: ChapterId[];
  /** True when the traveler chose these by hand. */
  picked: boolean;
  /** An empty list goes back to the automatic guess. */
  onPick: (next: ChapterId[]) => void;
}) {
  const [message, setMessage] = useState("");
  const own: ChapterId[] = kinds.filter((k) => k !== "etc");
  return (
    <View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {CHAPTERS.filter((k) => k.id !== "etc").map((k) => {
          const on = own.includes(k.id);
          return (
            <Chip
              key={k.id}
              label={on ? `${k.label} ✓` : k.label}
              selected={on}
              onPress={() => {
                if (on && own.length === 1) return setMessage("종류는 하나 이상 있어야 해요. 다른 종류를 먼저 골라 주세요.");
                setMessage("");
                onPick(on ? own.filter((x) => x !== k.id) : [...own, k.id]);
              }}
            />
          );
        })}
      </View>
      {!!message && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.danger, marginTop: 8 }}>
          {message}
        </Text>
      )}
      {picked && <Action title="자동 분류로 되돌리기" tone="link" onPress={() => { setMessage(""); onPick([]); }} />}
    </View>
  );
}
