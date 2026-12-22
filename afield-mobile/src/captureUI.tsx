import React, { useRef, useState } from "react";
import { View, Text, Image, ScrollView, ActivityIndicator } from "react-native";
import { Action } from "./ui";
import { ui } from "./theme";
import { useTrips } from "./store";
import { extractCapture } from "./captureRun";
import { pickCapture } from "./captureMedia";
import type { CaptureMedia, InspirationPost, ExtractedCandidate } from "./data";

const clock = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

export function MediaStrip({
  media,
  highlight,
}: {
  media: CaptureMedia[];
  highlight?: string[];
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
      {media.map((m) => (
        <View key={m.id} style={{ marginRight: 6 }}>
          <Image
            accessibilityLabel={m.frameAtMs !== undefined ? `${clock(m.frameAtMs)} 장면` : "스크린샷"}
            source={{ uri: m.uri }}
            style={{
              width: 64,
              height: 112,
              borderRadius: 6,
              backgroundColor: ui.line,
              borderWidth: highlight?.includes(m.id) ? 2 : 0,
              borderColor: ui.blue,
            }}
          />
          {m.frameAtMs !== undefined && (
            <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>{clock(m.frameAtMs)}</Text>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

export function candidateSource(c: ExtractedCandidate): string {
  if (c.kind === "screen")
    return `화면에서 발견${c.confidence === "low" ? " · 불확실" : ""}`;
  return c.kind === "manual" ? "직접 추가" : c.kind === "mention" ? "@mention에서 발견" : "캡션에서 발견";
}

const statusText: Record<string, string> = {
  not_requested: "아직 화면 글자를 읽지 않았어요.",
  done: "화면 글자를 읽었어요.",
  failed: "인식에 실패했어요.",
  unavailable: "인식 서버가 아직 연결되지 않았어요.",
};

// Original media, user's note, extraction status and (re)run, shown on a capture post.
export function CapturePanel({
  tripId,
  post,
  onMessage,
  split,
  little,
}: {
  tripId: string;
  post: InspirationPost;
  onMessage: (m: string) => void;
  // The screen sorts what was read into places, things to buy and tips itself, so a "places found"
  // message would only confuse. `little` = the caption alone gave next to nothing.
  split?: boolean;
  little?: boolean;
}) {
  const { trips, applyCaptureExtraction, attachPostCapture } = useTrips();
  const [busy, setBusy] = useState("");
  const [showText, setShowText] = useState(false);
  const locked = useRef(false);
  const capture = post.capture;
  const trip = trips.find((t) => t.id === tripId);
  // Reels/videos: the link alone has no readable places. Attach a screen recording or
  // screenshots of the video, then read the places shown on screen.
  async function attach() {
    if (locked.current || !trip) return;
    locked.current = true;
    try {
      setBusy("파일 고르는 중");
      const picked = await pickCapture(setBusy);
      if (!picked) return;
      const r = attachPostCapture(tripId, post.id, picked);
      if (!r.ok || !r.post) return onMessage(r.message);
      setBusy("화면 글자 읽는 중");
      const result = await extractCapture(trip, r.post, applyCaptureExtraction, setBusy);
      if (!split || !result.ok) onMessage(result.message);
    } catch (e) {
      onMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "파일을 읽지 못했어요.");
    } finally {
      setBusy("");
      locked.current = false;
    }
  }
  const isVideo = /\/(reel|reels|tv)\//.test(post.url) || ["youtube", "tiktok"].includes(post.platform || "");
  if (!capture)
    return (
      <View style={{ marginBottom: 12, paddingVertical: 4 }}>
        {busy ? (
          <Text style={{ fontSize: 16, color: ui.muted }}>{busy}</Text>
        ) : (
          <View style={little ? { padding: 16, borderRadius: 16, backgroundColor: ui.subtle } : undefined}>
            {little && (
              <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: "700", color: ui.ink, marginBottom: 4 }}>
                {isVideo ? "영상 속 글은 아직 못 읽었어요" : "사진 속 글은 아직 못 읽었어요"}
              </Text>
            )}
            {(little || isVideo) && (
              <Text style={{ fontSize: 16, lineHeight: 23, color: ui.ink, marginBottom: 6 }}>
                {isVideo
                  ? "릴스는 링크만으로 내용을 읽을 수 없어요. 영상을 화면 녹화하거나 캡처해서 붙여 주세요."
                  : "인스타에서 사진을 끝까지 넘기며 화면 녹화한 뒤 붙이면, 사진마다 적힌 내용까지 나눠 드려요."}
              </Text>
            )}
            <Action
              title={little || isVideo ? "화면 녹화·스크린샷 붙이기" : "사진 속 내용도 읽기 · 화면 녹화나 스크린샷 붙이기"}
              tone={little ? "primary" : isVideo ? "secondary" : "link"}
              onPress={() => void attach()}
            />
          </View>
        )}
      </View>
    );
  async function run() {
    if (locked.current || !trip || !post) return;
    locked.current = true;
    setBusy("화면 글자 읽는 중");
    const result = await extractCapture(trip, post, applyCaptureExtraction, setBusy);
    if (!split || !result.ok) onMessage(result.message);
    setBusy("");
    locked.current = false;
  }
  return (
    <View style={{ marginBottom: 12 }}>
      {!!capture.media.length && <MediaStrip media={capture.media} />}
      <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>
        {capture.kind === "screen_recording"
          ? `화면 녹화 ${Math.round((capture.videoDurationMs || 0) / 1000)}초 · 장면 ${capture.media.length}장 보관`
          : `스크린샷 ${capture.media.length}장 보관`}
        {" · "}
        {capture.extraction.message && capture.extraction.status !== "done"
          ? capture.extraction.message
          : statusText[capture.extraction.status]}
      </Text>
      {!!capture.note && (
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginTop: 8 }}>
          메모 · {capture.note}
        </Text>
      )}
      {busy ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 12 }}>
          <ActivityIndicator />
          <Text style={{ fontSize: 16, color: ui.muted }}>{busy}</Text>
        </View>
      ) : (
        <>
          {!!capture.media.length && (
            <Action
              title={capture.extraction.status === "not_requested" ? (split ? "화면 글자 읽기" : "화면에서 장소 인식") : "다시 인식"}
              tone="link"
              onPress={run}
            />
          )}
          <Action title="화면 녹화·스크린샷 더 붙이기" tone="link" onPress={() => void attach()} />
        </>
      )}
      {!!capture.screenText && (
        <>
          <Action
            title={showText ? "읽은 화면 글자 접기" : "읽은 화면 글자 보기"}
            tone="link"
            onPress={() => setShowText(!showText)}
          />
          {showText && (
            <Text selectable style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginBottom: 12 }}>
              {capture.screenText}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
