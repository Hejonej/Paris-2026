import React, { useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Page, H, P, Label, Action, Field, s } from "../../../ui";
import { ui } from "../../../theme";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { platforms, captureError, createCapturePost } from "../../../capture";
import { pickCapture } from "../../../captureMedia";
import type { PickedCapture } from "../../../captureMedia";
import { extractCapture } from "../../../captureRun";
import { MediaStrip } from "../../../captureUI";
import type { SourcePlatform } from "../../../data";

export default function CaptureImport() {
  const { tripId, returnTo, date } = useTripParams();
  const { trips, addCapture, applyCaptureExtraction } = useTrips();
  const trip = trips.find((t) => t.id === tripId);
  const router = useRouter();
  const [platform, setPlatform] = useState<SourcePlatform>("xiaohongshu");
  const [picked, setPicked] = useState<PickedCapture>();
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [pasted, setPasted] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [busy, setBusy] = useState("");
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
      const result = await extractCapture(trip, post, applyCaptureExtraction, setBusy);
      message = result.message;
    }
    setBusy("");
    locked.current = false;
    router.replace({
      pathname: "/trip/[tripId]/inspiration/[postId]",
      params: { tripId, postId: post.id, returnTo, date, notice: message },
    });
  }
  const count = picked?.media.length || 0;
  return (
    <Page>
      <Label>{trip?.name || "여행"} · 캡처에서 장소 찾기</Label>
      <H>스크린샷·화면 녹화</H>
      <P>
        장소 이름이 화면 글자로만 나오는 릴스나 샤오홍슈 글도 저장할 수 있어요. 원본 이미지는
        이 기기에 보관하고, 찾은 이름은 확인 전까지 후보로만 둬요.
      </P>
      <Text style={s.title}>출처</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 10 }}>
        {platforms.map((p) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityState={{ selected: platform === p.id }}
            onPress={() => setPlatform(p.id)}
            style={{
              minHeight: 36,
              paddingHorizontal: 12,
              justifyContent: "center",
              borderRadius: 6,
              borderWidth: 1,
              borderColor: platform === p.id ? ui.ink : ui.line,
              backgroundColor: platform === p.id ? ui.ink : ui.surface,
            }}
          >
            <Text style={{ fontSize: 13, color: platform === p.id ? ui.surface : ui.ink }}>
              {p.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Action
        title={count ? "다시 선택" : "스크린샷·화면 녹화 선택"}
        tone={count ? "secondary" : undefined}
        onPress={choose}
        disabled={!!busy}
      />
      <Text style={{ fontSize: 12, lineHeight: 18, color: ui.muted, marginBottom: 8 }}>
        스크린샷 최대 20장 또는 화면 녹화. 영상은 1.5초 간격으로 최대 24장면을 뽑아 읽어요.
        음성으로만 말하는 장소는 아직 인식하지 않아요.
      </Text>
      {!!picked && (
        <View style={{ marginBottom: 12 }}>
          <Text style={{ fontSize: 13, color: ui.ink, marginBottom: 6 }}>
            {picked.kind === "screen_recording"
              ? `화면 녹화 ${Math.round((picked.videoDurationMs || 0) / 1000)}초 · 장면 ${count}장`
              : `스크린샷 ${count}장`}
          </Text>
          <MediaStrip media={picked.media} />
        </View>
      )}
      <Field
        accessibilityLabel="원본 링크"
        placeholder="원본 링크 (선택)"
        value={link}
        onChangeText={setLink}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={2000}
      />
      <Field
        accessibilityLabel="제목"
        placeholder="제목 (선택) · 예: 상하이 우캉루 카페 모음"
        value={title}
        onChangeText={setTitle}
        maxLength={200}
      />
      <Field
        accessibilityLabel="메모"
        placeholder="메모 (선택) · 인식에 참고해요"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={2000}
      />
      <Action
        title={showPaste ? "붙여 넣은 글 접기" : "화면 글자·캡션 직접 붙여 넣기"}
        tone="link"
        onPress={() => setShowPaste(!showPaste)}
      />
      {showPaste && (
        <>
          <Field
            accessibilityLabel="붙여 넣은 글"
            placeholder="사진 앱 ‘텍스트 인식’으로 복사한 글이나 캡션"
            value={pasted}
            onChangeText={setPasted}
            multiline
            maxLength={20000}
            style={{ minHeight: 96, textAlignVertical: "top" }}
          />
          <Text style={{ fontSize: 12, color: ui.muted, marginBottom: 8 }}>
            붙여 넣은 글은 서버 없이 이 기기에서 줄 단위로 후보를 만들어요.
          </Text>
        </>
      )}
      {!!busy && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 12 }}>
          <ActivityIndicator />
          <Text style={{ fontSize: 13, color: ui.muted }}>{busy}</Text>
        </View>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginVertical: 10 }}>
          {error}
        </Text>
      )}
      <Action
        title={count ? "저장하고 장소 인식" : "저장"}
        tone="primary"
        disabled={!!busy || (!count && !pasted.trim())}
        onPress={() => save(true)}
      />
      {!!count && (
        <Action
          title="인식 없이 원본만 저장"
          tone="link"
          disabled={!!busy}
          onPress={() => save(false)}
        />
      )}
    </Page>
  );
}
