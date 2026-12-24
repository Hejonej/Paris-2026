import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useInbox } from "./inboxStore";
import { pickCapture } from "./captureMedia";
import { cardLayer, radius, ui } from "./theme";

type Icon = React.ComponentProps<typeof Ionicons>["name"];

/** Just found somewhere: save it first, with no trip needed. */
export function DiscoverBox({ empty }: { empty?: boolean }) {
  const inbox = useInbox();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save(input: Parameters<typeof inbox.receive>[0]) {
    const r = await inbox.receive(input);
    if (r.ok && r.itemId) router.push({ pathname: "/inbox/[itemId]", params: { itemId: r.itemId } });
    else setMessage(r.message);
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "가져오지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const paste = () =>
    run(async () => {
      // Read only on tap, so the iPhone asks about pasting at a moment that makes sense.
      const text = (await Clipboard.getStringAsync().catch(() => "")).trim();
      if (!text) return setMessage("복사한 링크가 없어요. SNS에서 ‘링크 복사’를 누른 뒤 다시 눌러 주세요.");
      await save({ text, via: "clipboard" });
    });
  const photos = () =>
    run(async () => {
      const picked = await pickCapture(setMessage);
      setMessage("");
      if (picked) await save({ media: picked.media, mediaKind: picked.kind, videoDurationMs: picked.videoDurationMs, via: "typed" });
    });
  const button = (icon: Icon, label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress} style={({ pressed }) => [styles.half, { opacity: pressed || busy ? 0.6 : 1 }]}>
      <Ionicons name={icon} size={20} color={ui.ink} />
      <Text style={styles.halfText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.box, empty && { backgroundColor: ui.lemon, borderColor: ui.slotLine }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={styles.boxTitle}>방금 발견한 곳이 있나요?</Text>
        {busy && <ActivityIndicator />}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {button("link", "링크 붙여넣기", paste)}
        {button("image-outline", "사진·캡처", photos)}
      </View>
      {!!message && <Text accessibilityRole="alert" style={styles.note}>{message}</Text>}
    </View>
  );
}

export type StartWay = "booked" | "city";
/** 여행은 어떻게 시작됐나요? Three situations to recognise, nothing to fill in (user decision 12-24). */
export function StartChoices({ onPick, onCollect }: { onPick: (way: StartWay) => void; onCollect: () => void }) {
  return (
    <View style={{ gap: 12 }}>
      <Choice icon="airplane-outline" title="이미 예약했어요" detail="항공권 캡처로 여행 만들기" onPress={() => onPick("booked")} />
      <Choice icon="location-outline" title="가고 싶은 곳이 있어요" detail="도시 하나만 고르기" onPress={() => onPick("city")} />
      <Choice icon="bookmark-outline" title="아직 정해진 건 없어요" detail="장소부터 모아 보기" onPress={onCollect} />
    </View>
  );
}
function Choice({ icon, title, detail, onPress }: { icon: Icon; title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${detail}`} onPress={onPress} style={({ pressed }) => [styles.choice, { opacity: pressed ? 0.7 : 1 }]}>
      <Ionicons name={icon} size={24} color={ui.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text lineBreakStrategyIOS="hangul-word" style={styles.choiceTitle}>{title}</Text>
        <Text style={styles.note}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={ui.muted} />
    </Pressable>
  );
}
/** One quiet line that leads somewhere. */
export function LinkRow({ icon, text, detail, onPress, last }: { icon: Icon; text: string; detail?: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${text}, ${detail}` : text}
      onPress={onPress}
      style={({ pressed }) => [styles.link, last && { borderBottomWidth: 0 }, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={22} color={ui.ink} />
      <Text style={styles.linkText}>{text}</Text>
      {!!detail && <Text style={styles.note}>{detail}</Text>}
      <Ionicons name="chevron-forward" size={18} color={ui.muted} />
    </Pressable>
  );
}
const styles = StyleSheet.create({
  box: { ...cardLayer, padding: 16, gap: 12 },
  boxTitle: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  half: { flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: radius.control, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
  halfText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  note: { fontSize: 16, lineHeight: 22, color: ui.muted },
  choice: { ...cardLayer, flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 18, minHeight: 88, paddingVertical: 14 },
  choiceTitle: { fontSize: 18, lineHeight: 26, fontWeight: "600", color: ui.ink },
  link: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, borderBottomWidth: 1, borderColor: ui.hair },
  linkText: { flex: 1, fontSize: 17, fontWeight: "600", color: ui.ink },
});
