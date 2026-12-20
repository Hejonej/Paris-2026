import React, { useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, Image, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useInbox } from "../../../inboxStore";
import { useRouter } from "expo-router";
import { Page, Field } from "../../../ui";
import { ui } from "../../../theme";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { platforms, captureError, createCapturePost } from "../../../capture";
import { pickCapture } from "../../../captureMedia";
import type { PickedCapture } from "../../../captureMedia";
import { extractCapture } from "../../../captureRun";
import type { SourcePlatform } from "../../../data";

export default function CaptureImport() {
  const { tripId, returnTo, date } = useTripParams();
  const { trips, addCapture, applyCaptureExtraction } = useTrips();
  const trip = trips.find((t) => t.id === tripId);
  const router = useRouter();
  const inbox = useInbox();
  const [platform, setPlatform] = useState<SourcePlatform>("xiaohongshu");
  const [picked, setPicked] = useState<PickedCapture>();
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [pasted, setPasted] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [busy, setBusy] = useState("");
  const [step, setStep] = useState<{ done: number; total: number; found: string[] } | null>(null);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const errorText = (e: unknown, fallback: string) =>
    e && typeof e === "object" && "message" in e ? String(e.message) : fallback;

  async function choose() {
    if (locked.current) return;
    locked.current = true;
    setError("");
    setBusy("선택한 파일 저장 중");
    try {
      const result = await pickCapture(setBusy);
      if (result) setPicked(result);
    } catch (e) {
      setError(errorText(e, "선택한 파일을 읽지 못했어요."));
    } finally {
      locked.current = false;
      setBusy("");
    }
  }
  // Instagram (or any SNS) link copied to the clipboard: saved like a share, then its places are
  // reviewed on the usual screen with this trip already chosen.
  async function pasteLink() {
    if (locked.current) return;
    setError("");
    const raw = await Clipboard.getStringAsync().catch(() => "");
    if (!raw.trim()) return setError("복사한 링크가 없어요. 인스타에서 ‘링크 복사’를 누른 뒤 다시 눌러 주세요.");
    locked.current = true;
    setBusy("링크 저장 중");
    const r = await inbox.receive({ text: raw, via: "clipboard" });
    setBusy("");
    locked.current = false;
    if (!r.ok || !r.itemId) return setError(r.message);
    router.push({ pathname: "/inbox/[itemId]", params: { itemId: r.itemId, tripId } });
  }
  async function save(extract: boolean) {
    if (locked.current || !trip) return;
    const input = {
      platform,
      link,
      title,
      note,
      pastedText: pasted,
      kind: picked?.kind || ("screenshots" as const),
      media: picked?.media || [],
      videoDurationMs: picked?.videoDurationMs,
      now: new Date().toISOString(),
    };
    const invalid = captureError(input);
    if (invalid) return setError(invalid);
    locked.current = true;
    setError("");
    const post = createCapturePost(input);
    const saved = addCapture(tripId, post);
    if (!saved.ok) {
      locked.current = false;
      return setError(saved.message);
    }
    let message = saved.message;
    if (extract && post.capture?.media.length) {
      setBusy("화면 글자 읽는 중");
      const result = await extractCapture(trip, post, applyCaptureExtraction, setBusy, setStep);
      message = result.message;
    }
    setBusy("");
    setStep(null);
    locked.current = false;
    router.replace({
      pathname: "/trip/[tripId]/inspiration/[postId]",
      params: { tripId, postId: post.id, returnTo, date, notice: message },
    });
  }
  const count = picked?.media.length || 0;
  const extras = [link, title, note, pasted].filter((v) => v.trim()).length;
  const tile = { width: "23.5%" as const, aspectRatio: 9 / 16, borderRadius: 10 };
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <Page>
        {!count ? (
          <>
            <Text style={c.h1}>캡처로 장소 찾기</Text>
            <Text style={c.sub}>{trip?.name || "여행"}에 저장돼요</Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="스크린샷·화면 녹화 고르기"
                disabled={!!busy}
                onPress={choose}
                style={[c.drop, { flex: 1 }]}
              >
                <View style={c.dropIcon}>
                  <Ionicons name="images-outline" size={28} color={ui.lemon} />
                </View>
                <Text style={c.dropTitle}>스크린샷·{"\n"}화면 녹화</Text>
                <Text style={c.dropHint}>20장까지 · 녹화는 장면을 뽑아 읽어요</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="복사한 인스타 링크 붙여넣기"
                disabled={!!busy}
                onPress={pasteLink}
                style={[c.drop, c.linkTile, { flex: 1 }]}
              >
                <View style={c.dropIcon}>
                  <Ionicons name="link" size={28} color={ui.lemon} />
                </View>
                <Text style={c.dropTitle}>인스타 링크{"\n"}붙여넣기</Text>
                <Text style={[c.dropHint, { color: ui.muted }]}>‘링크 복사’ 후 누르세요</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            {!!step && (
              <View style={c.prog}>
                <Text style={c.progTitle}>화면 글자 읽는 중 · {step.done}/{step.total}</Text>
                <Text style={c.progSub}>다 읽으면 찾은 곳을 확인하는 화면으로 넘어가요</Text>
                <View style={c.track}>
                  <View style={[c.fill, { width: `${Math.round((step.done / Math.max(1, step.total)) * 100)}%` }]} />
                </View>
              </View>
            )}
            {!step && <View style={c.head}>
              <Text style={c.headTitle}>
                {picked!.kind === "screen_recording"
                  ? `화면 녹화 ${Math.round((picked!.videoDurationMs || 0) / 1000)}초 · 장면 ${count}장`
                  : `스크린샷 ${count}장`}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setPicked(undefined)} disabled={!!busy} hitSlop={8}>
                <Text style={c.headLink}>모두 지우기</Text>
              </Pressable>
            </View>}
            <View style={c.grid}>
              {picked!.media.map((m, i) => (
                <View key={m.id} style={tile}>
                  <Image
                    accessibilityLabel={`${i + 1}번 캡처`}
                    source={{ uri: m.uri }}
                    style={{ width: "100%", height: "100%", borderRadius: 10, backgroundColor: ui.line }}
                  />
                  <Text style={c.num}>{i + 1}</Text>
                  {!!step && i < step.done && (
                    <View style={c.read}>
                      <Ionicons name="checkmark" size={26} color={ui.ink} />
                    </View>
                  )}
                  {!!step && i >= step.done && i < step.done + 4 && <View style={c.reading} />}
                  {!!step && i >= step.done + 4 && <View style={c.waiting} />}
                </View>
              ))}
              {!step && <Pressable
                accessibilityRole="button"
                accessibilityLabel="다시 고르기"
                disabled={!!busy}
                onPress={choose}
                style={[tile, c.addTile]}
              >
                <Ionicons name="images-outline" size={24} color={ui.ink} />
                <Text style={c.addText}>다시 고르기</Text>
              </Pressable>}
            </View>
            {!!step && (
              <>
                <Text style={c.label}>지금까지 찾은 곳 {step.found.length}</Text>
                {step.found.map((name) => (
                  <View key={name} style={c.found}>
                    <View style={c.foundDot}>
                      <Ionicons name="checkmark" size={16} color={ui.ink} />
                    </View>
                    <Text style={c.foundText} numberOfLines={2}>{name}</Text>
                  </View>
                ))}
              </>
            )}
          </>
        )}
        {!step && <>
        <Text style={c.label}>어디서 봤나요</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
          {platforms.map((p) => {
            const on = platform === p.id;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setPlatform(p.id)}
                style={[c.chip, on && c.chipOn]}
              >
                <Text style={[c.chipText, on && { fontWeight: "800" }]}>{p.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showPaste }}
          onPress={() => setShowPaste(!showPaste)}
          style={c.row}
        >
          <Text style={c.rowText} numberOfLines={1}>링크 · 제목 · 메모 · 글 붙여 넣기</Text>
          <Text style={c.rowAction}>{showPaste ? "접기" : extras ? `${extras}개 입력함 ›` : "추가 ›"}</Text>
        </Pressable>
        {showPaste && (
          <View style={{ marginTop: 10 }}>
            <Field
              accessibilityLabel="원본 링크"
              placeholder="원본 링크"
              value={link}
              onChangeText={setLink}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              maxLength={2000}
            />
            <Field
              accessibilityLabel="제목"
              placeholder="제목 · 예: 상하이 우캉루 카페 모음"
              value={title}
              onChangeText={setTitle}
              maxLength={200}
            />
            <Field
              accessibilityLabel="메모"
              placeholder="메모 · 인식에 참고해요"
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={2000}
            />
            <Field
              accessibilityLabel="붙여 넣은 글"
              placeholder="화면 글자나 캡션 붙여 넣기 (사진 앱 ‘텍스트 인식’으로 복사)"
              value={pasted}
              onChangeText={setPasted}
              multiline
              maxLength={20000}
              style={{ minHeight: 96, textAlignVertical: "top" }}
            />
          </View>
        )}
        </>}
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: ui.danger, fontSize: 16, marginVertical: 10 }}>
            {error}
          </Text>
        )}
        <View style={{ height: 150 }} />
      </Page>
      <View style={c.bar}>
        {busy ? (
          <View style={[c.btn, c.btnOff, { flexDirection: "row", gap: 10 }]}>
            <ActivityIndicator color="#fff" />
            <Text style={c.btnText}>{busy}</Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !count && !pasted.trim() }}
            disabled={!count && !pasted.trim()}
            onPress={() => save(true)}
            style={[c.btn, !count && !pasted.trim() && c.btnOff]}
          >
            <Text style={[c.btnText, !(!count && !pasted.trim()) && { color: ui.lemon }]}>
              {count ? `${count}장에서 장소 찾기` : pasted.trim() ? "붙여 넣은 글에서 장소 찾기" : "장소 찾기"}
            </Text>
          </Pressable>
        )}
        {!!count && !busy && (
          <Pressable accessibilityRole="button" onPress={() => save(false)} hitSlop={6}>
            <Text style={c.saveOnly}>찾지 않고 원본만 저장</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const c = StyleSheet.create({
  h1: { fontSize: 27, fontWeight: "800", color: ui.ink, marginTop: 4 },
  sub: { fontSize: 16, color: ui.muted, marginTop: 4, marginBottom: 18 },
  drop: {
    minHeight: 220,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: ui.ink,
    backgroundColor: ui.lemon,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 20,
  },
  linkTile: { backgroundColor: ui.surface, borderColor: "#BBBBBB" },
  dropIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" },
  dropTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800", color: ui.ink, textAlign: "center" },
  dropHint: { fontSize: 16, lineHeight: 22, color: ui.lemonInk, textAlign: "center" },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 4, marginBottom: 10 },
  headTitle: { fontSize: 19, fontWeight: "800", color: ui.ink, flexShrink: 1 },
  headLink: { fontSize: 16, color: ui.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  num: {
    position: "absolute",
    left: 5,
    top: 5,
    fontSize: 12,
    color: "#fff",
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 8,
    overflow: "hidden",
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  addTile: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#BBBBBB",
    backgroundColor: ui.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  addText: { fontSize: 15, color: ui.ink, textAlign: "center" },
  label: { fontSize: 17, fontWeight: "800", color: ui.ink, marginTop: 24, marginBottom: 10 },
  chip: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: ui.lemon, borderColor: ui.ink, borderWidth: 1.5 },
  chipText: { fontSize: 16, color: ui.ink },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minHeight: 56,
    marginTop: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: ui.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  rowText: { fontSize: 16, color: ui.muted, flexShrink: 1 },
  rowAction: { fontSize: 16, fontWeight: "700", color: ui.ink },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 30,
    backgroundColor: ui.bg,
    borderTopWidth: 1,
    borderTopColor: ui.line,
  },
  btn: { minHeight: 56, borderRadius: 16, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" },
  btnOff: { backgroundColor: "#D6D6D6" },
  btnText: { fontSize: 18, fontWeight: "800", color: "#fff" },
  prog: {
    backgroundColor: ui.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  progTitle: { fontSize: 18, fontWeight: "800", color: ui.ink },
  progSub: { fontSize: 16, color: ui.muted, marginTop: 4 },
  track: { height: 8, borderRadius: 4, backgroundColor: "#EEEEEE", marginTop: 12, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: ui.ink },
  read: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 10,
    backgroundColor: "rgba(254,249,220,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  reading: { ...StyleSheet.absoluteFillObject, borderRadius: 10, borderWidth: 3, borderColor: ui.ink },
  waiting: { ...StyleSheet.absoluteFillObject, borderRadius: 10, backgroundColor: "rgba(250,250,250,0.55)" },
  found: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: ui.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  foundDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: ui.lemon,
    borderWidth: 1.5,
    borderColor: ui.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  foundText: { flex: 1, fontSize: 16, fontWeight: "700", color: ui.ink },
  saveOnly: { fontSize: 16, color: "#555", textAlign: "center", textDecorationLine: "underline", marginTop: 10 },
});
