import React, { useEffect, useRef, useState } from "react";
import { View, Text, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Page, Action } from "../ui";
import { ui } from "../theme";
import { useInbox } from "../inboxStore";
import { routeValue } from "../route";

// Landing screen for anything shared into Afield: a deep link afield://share?url=…&text=…
// (iOS Shortcut, Android, tests) or the native share extension via ShareIntentBridge.
// It saves first and asks nothing; reviewing is always optional and later.
export default function ShareReceived() {
  const router = useRouter();
  const p = useLocalSearchParams<{ url?: string; text?: string; title?: string; itemId?: string; notice?: string }>();
  const inbox = useInbox();
  const [result, setResult] = useState<{ ok: boolean; message: string; itemId?: string }>(
    routeValue(p.itemId)
      ? { ok: true, message: routeValue(p.notice) || "보관함에 저장했어요.", itemId: routeValue(p.itemId) }
      : { ok: false, message: "" },
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current || routeValue(p.itemId)) return;
    started.current = true;
    const text = [routeValue(p.title), routeValue(p.text)].filter(Boolean).join("\n");
    inbox
      .receive({ text, url: routeValue(p.url), via: "share" })
      .then(setResult);
  }, []);
  const item = inbox.state.items.find((i) => i.id === result.itemId);
  if (!result.message)
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 10 }}>
        <ActivityIndicator />
        <Text style={{ color: ui.muted }}>보관함에 저장 중</Text>
      </View>
    );
  return (
    <Page>
      <Text accessibilityRole="alert" style={{ fontSize: 20, fontWeight: "700", color: result.ok ? ui.ink : ui.danger }}>
        {result.ok ? "보관함에 저장했어요" : "저장하지 못했어요"}
      </Text>
      <Text style={{ fontSize: 15, color: ui.ink, marginTop: 8, lineHeight: 22 }}>{result.message}</Text>
      {!!item && (
        <Text numberOfLines={2} style={{ fontSize: 13, color: ui.muted, marginTop: 6 }}>
          {item.post.name}
        </Text>
      )}
      <Text style={{ fontSize: 13, color: ui.muted, marginTop: 14, lineHeight: 19 }}>
        일정은 나중에 정해도 돼요. 보던 앱으로 돌아가려면 화면 왼쪽 위의 ◀ 앱 이름을 누르세요.
      </Text>
      {result.ok && item && (
        <Action
          title="지금 장소 확인"
          tone="secondary"
          onPress={() => router.replace({ pathname: "/inbox/[itemId]", params: { itemId: item.id } })}
        />
      )}
      <Action title="보관함 보기" tone="link" onPress={() => router.replace("/inbox")} />
    </Page>
  );
}
