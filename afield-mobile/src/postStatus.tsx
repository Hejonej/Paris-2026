import React from "react";
import { Text, View } from "react-native";
import { ui } from "./theme";
import type { Trip } from "./data";

export type PostState = "new" | "seen" | "done";
export function postState(trip: Trip | undefined, postId: string): PostState {
  const post = trip?.inspirations?.find((p) => p.id === postId);
  if (post?.reviewed) return "done";
  return trip?.importedPlaces?.some((p) => p.sourcePostIds.includes(postId)) ? "seen" : "new";
}

// 안 봄 / 보는 중 (some places saved) / 완료 (marked done): one look tells where a post stands.
export function PostStatus({ status }: { status: PostState }) {
  const look = {
    new: { text: "안 봄", bg: ui.blueSoft, fg: ui.blue },
    seen: { text: "보는 중", bg: ui.subtle, fg: ui.ink },
    done: { text: "완료 ✓", bg: ui.ink, fg: "#fff" },
  }[status];
  return (
    <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: look.bg, marginBottom: 10 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: look.fg }}>{look.text}</Text>
    </View>
  );
}
