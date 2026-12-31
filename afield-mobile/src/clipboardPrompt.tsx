// "Save instantly" without a share button: when the app comes to the front and the clipboard holds
// a link (checked without reading it, so iOS shows no paste prompt), offer to save it in one tap.
import React, { useEffect, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useInbox } from "./inboxStore";
import { inAmapVisit } from "./amapVisit";
import { ui } from "./theme";

export function ClipboardPrompt() {
  const inbox = useInbox();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [offer, setOffer] = useState(false);
  const [note, setNote] = useState<{ text: string; itemId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lastSaved = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    const check = () =>
      Clipboard.hasUrlAsync()
        .then((has) => alive && setOffer(has && !inAmapVisit()))
        .catch(() => {});
    check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
      else setOffer(false);
    });
    return () => {
      alive = false;
      sub.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function show(text: string, itemId?: string) {
    setNote({ text, itemId });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 6000);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    const raw = (await Clipboard.getStringAsync().catch(() => "")).trim();
    setOffer(false);
    if (!raw) {
      setBusy(false);
      return;
    }
    if (raw === lastSaved.current) {
      setBusy(false);
      return show("이미 보관함에 저장한 링크예요.");
    }
    const r = await inbox.receive({ text: raw, via: "clipboard" });
    setBusy(false);
    if (r.ok) lastSaved.current = raw;
    show(r.ok ? "보관함에 저장했어요." : r.message, r.ok ? r.itemId : undefined);
  }

  if (!offer && !note) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 12, right: 12, top: insets.top + 6, zIndex: 50 }}
    >
      <View
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingLeft: 14,
          paddingRight: 6,
          minHeight: 52,
          borderRadius: 14,
          backgroundColor: ui.ink,
          shadowColor: "#000",
          shadowOpacity: 0.15,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 3 },
          elevation: 4,
        }}
      >
        <Ionicons name={offer ? "link" : "checkmark-circle"} size={18} color="white" />
        <Text style={{ flex: 1, color: "white", fontSize: 16 }} numberOfLines={2}>
          {offer ? "방금 복사한 링크, 보관함에 저장할까요?" : note?.text}
        </Text>
        {offer ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="복사한 링크 보관함에 저장"
              onPress={save}
              style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderRadius: 10, backgroundColor: ui.blue }}
            >
              <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>{busy ? "저장 중" : "저장"}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="링크 저장 제안 닫기"
              onPress={() => setOffer(false)}
              hitSlop={6}
              style={{ minHeight: 40, minWidth: 36, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={20} color="#BBB" />
            </Pressable>
          </>
        ) : (
          !!note?.itemId && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setNote(null);
                router.push({ pathname: "/inbox/[itemId]", params: { itemId: note.itemId! } });
              }}
              style={{ minHeight: 40, paddingHorizontal: 10, justifyContent: "center" }}
            >
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 16 }}>장소 확인</Text>
            </Pressable>
          )
        )}
      </View>
    </View>
  );
}
