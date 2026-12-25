// 지인 테스트용 웹 버전의 바깥 틀: 초대 확인, 처음 안내, 의견 보내기. 아이폰 앱은 testGate.tsx(아무것도 안 함)를 씀.
import { inviteCode, whenLimited } from "./web/setup";
import React, { useEffect, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { usePathname } from "expo-router";
import { radius, ui } from "./theme";

const SEEN = "afield-test-started";
const installed = () => window.matchMedia("(display-mode: standalone)").matches || !!(navigator as any).standalone;
const body = { fontSize: 17, lineHeight: 26, color: ui.ink } as const;

function Button({ label, onPress, quiet, disabled }: { label: string; onPress: () => void; quiet?: boolean; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={{ minHeight: 52, borderRadius: radius.control, alignItems: "center", justifyContent: "center", backgroundColor: quiet ? ui.subtle : ui.ink, opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ fontSize: 17, fontWeight: "600", color: quiet ? ui.ink : ui.surface }}>{label}</Text>
    </Pressable>
  );
}
function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: ui.bg }}>
      <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: "700", color: ui.ink }}>{title}</Text>
      {children}
    </View>
  );
}

function Feedback() {
  const screen = usePathname();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"" | "sending" | "sent" | "failed">("");
  async function send() {
    setState("sending");
    const ok = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Afield-Code": inviteCode() },
      // 여행·장소 번호는 빼고 어느 화면인지만 보냄.
      body: JSON.stringify({ text, screen: screen.replace(/\/(trip|place|entry|inspiration|inbox)\/[^/]+/g, "/$1") }),
    }).then((r) => r.ok, () => false);
    setState(ok ? "sent" : "failed");
    if (ok) setText("");
  }
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="의견 보내기" hitSlop={{ left: 12 }} onPress={() => { setState(""); setOpen(true); }}
        style={{ position: "absolute", right: 0, top: "42%", paddingVertical: 14, paddingHorizontal: 2, borderTopLeftRadius: 8, borderBottomLeftRadius: 8, backgroundColor: ui.charcoal, opacity: 0.88 }}>
        <Text style={{ fontSize: 16, lineHeight: 20, fontWeight: "600", color: ui.surface }}>{"의\n견"}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: "rgba(0,0,0,0.35)" }}>
          <View style={{ padding: 20, gap: 14, borderRadius: radius.card, backgroundColor: ui.surface }}>
            <Text style={{ fontSize: 22, fontWeight: "700", color: ui.ink }}>{state === "sent" ? "고마워요, 잘 받았어요" : "무엇이 불편했나요?"}</Text>
            {state !== "sent" && (
              <TextInput multiline autoFocus value={text} onChangeText={setText} maxLength={2000} placeholder="헷갈린 곳, 안 되는 것, 좋았던 것 모두 좋아요"
                accessibilityLabel="의견" placeholderTextColor={ui.muted}
                style={{ minHeight: 130, padding: 14, fontSize: 17, lineHeight: 24, borderWidth: 1, borderColor: ui.line, borderRadius: radius.control, color: ui.ink, textAlignVertical: "top" }} />
            )}
            {state === "failed" && <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger }}>보내지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.</Text>}
            {state !== "sent" && <Button label={state === "sending" ? "보내는 중" : "보내기"} disabled={!text.trim() || state === "sending"} onPress={send} />}
            <Button quiet label="닫기" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

export function TestGate({ children }: { children: React.ReactNode }) {
  const [invited, setInvited] = useState<boolean | "offline">();
  const [started, setStarted] = useState(() => !!localStorage.getItem(SEEN));
  const [limit, setLimit] = useState("");
  useEffect(() => {
    whenLimited(setLimit);
    fetch("/api/me", { headers: { "X-Afield-Code": inviteCode() } }).then((r) => setInvited(r.ok), () => setInvited("offline"));
  }, []);
  if (invited === undefined) return null;
  if (!invited) return <Page title="초대 링크로 열어 주세요"><Text style={body}>받은 메시지의 Afield 링크를 다시 눌러 주세요.</Text></Page>;
  if (!started && !installed())
    return (
      <Page title="Afield 테스트">
        <Text style={body}>먼저 홈 화면에 추가해 주세요. 그래야 만든 여행이 지워지지 않아요.</Text>
        <Text style={body}>{"1. 사파리의 공유 버튼을 눌러요.\n2. ‘홈 화면에 추가’를 눌러요.\n3. 홈 화면의 Afield를 열어요."}</Text>
        <Text style={{ ...body, color: ui.muted }}>카카오톡 안에서 열렸다면 ‘Safari로 열기’를 먼저 눌러 주세요. 올린 사진과 글은 AI와 지도 서비스로 보내져요. 여권이나 카드 사진은 올리지 마세요.</Text>
        <Button quiet label="추가하지 않고 둘러보기" onPress={() => { localStorage.setItem(SEEN, "1"); setStarted(true); }} />
      </Page>
    );
  return (
    <View style={{ flex: 1 }}>
      {children}
      {!!limit && (
        <Pressable accessibilityRole="alert" onPress={() => setLimit("")} style={{ position: "absolute", left: 16, right: 16, bottom: 100, padding: 16, borderRadius: radius.control, backgroundColor: ui.ink }}>
          <Text style={{ fontSize: 16, lineHeight: 23, color: ui.surface }}>{limit} 직접 짜기와 저장은 계속 할 수 있어요.</Text>
        </Pressable>
      )}
      <Feedback />
    </View>
  );
}
