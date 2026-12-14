import { placeText } from "../../../../placeText";
import React, { useEffect, useRef, useState } from "react";
import { PostStatus } from "../../../../postStatus";
import { View, Text, Pressable, Linking } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Page, H, P, Label, Action, Field, s } from "../../../../ui";
import { useTripParams } from "../../../../route";
import { useTrips } from "../../../../store";
import { platformOf, platformLabel, postLink } from "../../../../capture";
import { CapturePanel, candidateSource } from "../../../../captureUI";
import { ui } from "../../../../theme";
import { nextPostToReview, reviewProgress } from "../../../../inspirationProgress";
export default function Inspiration() {
  const { tripId, postId, returnTo, date, review } = useTripParams();
  const { trips, confirmInstagram, addInspirationCandidate, markPostReviewed, mergePostCandidates } = useTrips();
  // Opened from "이어서 보기": one post at a time, save or skip, then straight to the next.
  const reviewMode = review === "1";
  const trip = trips.find((t) => t.id === tripId);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Places the screen reading just found start checked, so a list of 8 saves in one tap.
  const seenCandidates = useRef<Set<string> | null>(null);
  const candidateKey = (post?.candidates || []).map((c) => c.id).join("|");
  useEffect(() => {
    const ids = (post?.candidates || []).map((c) => c.id);
    if (!seenCandidates.current) {
      seenCandidates.current = new Set(ids);
      return;
    }
    const fresh = (post?.candidates || []).filter((c) => c.kind === "screen" && !seenCandidates.current!.has(c.id));
    ids.forEach((id) => seenCandidates.current!.add(id));
    if (fresh.length) setSelected((old) => new Set([...old, ...fresh.map((c) => c.id)]));
  }, [candidateKey]);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [manual, setManual] = useState("");
  const manualNames = [...new Set(manual.split(/\n|,|·/).map((n) => n.replace(/^\s*(\d+[.)]|[-•*])\s*/, "").trim()).filter((n) => n.length >= 2))];
  const [showOriginal, setShowOriginal] = useState(false);
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const [message, setMessage] = useState(typeof notice === "string" ? notice : "");
  const router = useRouter();
  if (!post)
    return (
      <Page>
        <H>게시물을 찾을 수 없어요</H>
      </Page>
    );
  const alreadySaved =
    trip?.importedPlaces?.filter((p) => p.sourcePostIds.includes(postId)) || [];
  const availableCandidates = post.candidates.filter(
    (c) => !alreadySaved.some((p) => p.name === c.name),
  );
  const posts = trip?.inspirations || [];
  const progress = reviewProgress(trip);
  function goNext(notice?: string) {
    const next = nextPostToReview(trip, postId);
    if (next)
      router.replace({
        pathname: "/trip/[tripId]/inspiration/[postId]",
        params: { tripId, postId: next.id, review: "1", returnTo, date, ...(notice ? { notice } : {}) },
      });
    else
      router.dismissTo({
        pathname: "/trip/[tripId]/(tabs)/candidates",
        params: { tripId, section: "places", returnTo, date },
      });
  }
  function savePlaces(candidateIds: string[], advance = false) {
    const result = confirmInstagram(
      tripId,
      candidateIds.map((candidateId) => ({ postId, candidateId })),
    );
    setMessage(result.message);
    if (result.ok) {
      setSelected(new Set());
      const ids = result.placeIds || [];
      if (reviewMode) {
        if (advance) goNext(result.message);
        return;
      }
      if (ids.length === 1)
        router.push({
          pathname: "/trip/[tripId]/place/[placeId]",
          params: { tripId, returnTo, date, placeId: ids[0] },
        });
    }
  }
  const index = posts.findIndex((p) => p.id === postId);
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
    <Page>
      {reviewMode && (
        <View style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: ui.muted }}>
              {`${index + 1} / ${posts.length}`}
            </Text>
            <Text style={{ fontSize: 13, color: ui.muted }}>{`남은 게시물 ${progress.left.filter((p) => p.id !== postId).length}개`}</Text>
          </View>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: ui.line, marginTop: 8, overflow: "hidden" }}>
            <View style={{ height: 4, backgroundColor: ui.ink, width: `${Math.max(2, Math.round((progress.seen / Math.max(1, posts.length)) * 100))}%` }} />
          </View>
        </View>
      )}
      <Label>
        {platformLabel(platformOf(post))}
        {post.capture ? " 캡처에서 발견" : "에서 발견"}
      </Label>
      <Label>
        {post.collection} · {post.category}
      </Label>
      <Text
        style={{
          fontSize: 25,
          lineHeight: 34,
          fontWeight: "700",
          color: ui.ink,
          marginBottom: 12,
        }}
      >
        {post.name}
      </Text>
      <PostStatus status={post.reviewed ? "done" : alreadySaved.length ? "seen" : "new"} />
      <P>장소를 골라 주소를 확인하세요. 일정은 나중에 AI가 제안해요.</P>
      <CapturePanel tripId={tripId} post={post} onMessage={setMessage} />
      {!!alreadySaved.length && (
        <View style={{ marginBottom: 14 }}>
          <Text style={s.title}>이 게시물에서 저장한 장소</Text>
          {alreadySaved.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`${placeText(p.name)} 위치 확인`}
              onPress={() =>
                router.push({
                  pathname: "/trip/[tripId]/place/[placeId]",
                  params: { tripId, placeId: p.id, returnTo, date },
                })
              }
              style={{
                flexDirection: "row",
                gap: 12,
                alignItems: "center",
                paddingVertical: 16,
                borderBottomWidth: 1,
                borderColor: ui.line,
                minHeight: 64,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 16,
                    lineHeight: 23,
                    color: ui.ink,
                    fontWeight: "600",
                  }}
                >
                  {placeText(p.name)}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: p.matchStatus === "confirmed" ? ui.blue : ui.muted,
                    marginTop: 5,
                  }}
                >
                  {p.matchStatus === "confirmed"
                    ? "주소 확인됨 · AI 배치 준비"
                    : "저장됨 · 주소 확인 필요"}
                </Text>
              </View>
              <Text style={{ fontSize: 22, color: ui.muted }}>›</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!postLink(post) && (
        <Action
          title={`${platformLabel(platformOf(post))} 원본 보기 ↗`}
          tone="link"
          onPress={() => {
            const url = postLink(post);
            if (url)
              Linking.openURL(url).catch(() =>
                setMessage("원본 링크를 열지 못했어요."),
              );
          }}
        />
      )}
      <P>{post.username ? "@" + post.username : ""}</P>
      <Action
        title={showOriginal ? "원본 내용 접기" : "원본 내용 펼쳐보기"}
        tone="link"
        onPress={() => setShowOriginal(!showOriginal)}
      />
      {showOriginal && (
        <Text
          selectable
          style={{
            fontSize: 15,
            lineHeight: 24,
            color: ui.ink,
            marginBottom: 24,
          }}
        >
          {post.caption ||
            (post.capture
              ? "붙여 넣은 글이 없어요. 위 이미지를 보고 장소 후보를 직접 추가할 수 있어요."
              : "내보내기 파일에 캡션이 없어요. 원본을 확인하고 장소 후보를 직접 추가할 수 있어요.")}
        </Text>
      )}
      {!!availableCandidates.length && (
        <>
          <Text style={s.title}>어디에 가고 싶나요?</Text>
          <P>
            아래 이름은 {post.capture ? "화면 글자나 붙여 넣은 글" : "캡션"}에서 찾은 제안이에요. 실제 장소 이름만 고르세요.
            없는 장소는 아래에 직접 적을 수 있어요.
          </P>
        </>
      )}
      {availableCandidates.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected.has(c.id) }}
          onPress={() =>
            setSelected((current) => {
              const next = new Set(current);
              if (next.has(c.id)) next.delete(c.id);
              else next.add(c.id);
              return next;
            })
          }
          style={{
            minHeight: 54,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderColor: ui.line,
          }}
        >
          <Text style={{ fontSize: 16, color: ui.ink }}>
            {selected.has(c.id) ? "☑" : "□"} {c.name}
          </Text>
          <Text style={{ fontSize: 13, color: ui.muted, marginTop: 5 }}>
            {candidateSource(c)} · 위치 확인 필요
          </Text>
          {!!c.description ? (
            <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 19, color: ui.ink, marginTop: 3 }}>
              {c.description}
            </Text>
          ) : !!c.evidence && (
            <Text numberOfLines={2} style={{ fontSize: 12, color: ui.muted, marginTop: 3 }}>
              화면 글자 “{c.evidence}”
            </Text>
          )}
        </Pressable>
      ))}
      {selected.size >= 2 && !mergeOpen && (
        <Action
          title={`선택한 ${selected.size}개를 한 장소로 합치기`}
          tone="link"
          onPress={() => setMergeOpen(true)}
        />
      )}
      {mergeOpen && selected.size >= 2 && (
        <View style={{ marginTop: 12, padding: 16, borderRadius: 12, backgroundColor: ui.surface, borderWidth: 1, borderColor: ui.line }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>어느 게 장소 이름인가요?</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: ui.muted, marginTop: 4, marginBottom: 8 }}>
            나머지 글은 그 장소의 메모로 들어가요.
          </Text>
          {availableCandidates
            .filter((c) => selected.has(c.id))
            .map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${c.name} 장소 이름으로 합치기`}
                onPress={() => {
                  const r = mergePostCandidates(tripId, postId, c.id, [...selected]);
                  setMessage(r.message);
                  if (r.ok) {
                    setSelected(new Set([c.id]));
                    setMergeOpen(false);
                  }
                }}
                style={{ minHeight: 48, paddingVertical: 12, borderTopWidth: 1, borderColor: ui.line }}
              >
                <Text numberOfLines={2} style={{ fontSize: 15, color: ui.ink }}>{c.name}</Text>
              </Pressable>
            ))}
          <Action title="취소" tone="link" onPress={() => setMergeOpen(false)} />
        </View>
      )}
      <View style={{ marginVertical: 20 }}>
        <Label>누락된 장소 직접 추가 · 여러 곳은 줄을 바꿔 적기</Label>
        <Field
          accessibilityLabel="게시물의 장소 이름"
          value={manual}
          onChangeText={setManual}
          maxLength={900}
          multiline
          placeholder={"원본에서 확인한 장소 이름\n영상에 나온 곳이 여럿이면 한 줄에 하나씩"}
          style={{ minHeight: 56 }}
        />
        <Action
          title={manualNames.length > 1 ? `${manualNames.length}곳 저장` : reviewMode ? "이 이름으로 저장" : "이 이름으로 저장하고 위치 확인"}
          secondary
          disabled={!manualNames.length}
          onPress={() => {
            // Several names at once (e.g. every place a reel shows): add each, then save them together.
            const ids: string[] = [];
            const failed: string[] = [];
            for (const name of manualNames) {
              const existing = post.candidates.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
              const result = existing ? { ok: true, candidateId: existing.id } : addInspirationCandidate(tripId, postId, name);
              if (result.ok && result.candidateId) ids.push(result.candidateId);
              else failed.push(name);
            }
            setManual(failed.join("\n"));
            if (ids.length) savePlaces(ids);
            else setMessage("장소 이름은 2~90자로 입력해 주세요.");
          }}
        />
      </View>
      {!reviewMode && selected.size > 0 && (
        <Action
          title={
            selected.size === 1
              ? "저장하고 위치 확인 →"
              : `선택한 ${selected.size}곳 저장하고 위치 확인`
          }
          disabled={!selected.size}
          onPress={() => {
            savePlaces([...selected]);
          }}
        />
      )}
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={{
            fontSize: 14,
            lineHeight: 22,
            color: ui.accent,
            marginTop: 12,
          }}
        >
          {message}
        </Text>
      )}
      {!reviewMode && (
        <Action
          title="저장한 장소 목록 보기"
          secondary
          onPress={() =>
            router.dismissTo({
              pathname: "/trip/[tripId]/(tabs)/candidates",
              params: { tripId, section: "places", returnTo, date },
            })
          }
        />
      )}
      {!reviewMode &&
        (post.reviewed ? (
          <Action title="완료 표시 지우기" tone="link" onPress={() => markPostReviewed(tripId, postId, undefined)} />
        ) : (
          <Action
            title={alreadySaved.length ? "이 게시물 완료 ✓" : "장소 없음 · 이 게시물 완료 ✓"}
            secondary
            onPress={() => {
              markPostReviewed(tripId, postId, alreadySaved.length ? "saved" : "skipped");
              setMessage("완료한 게시물로 표시했어요. 남은 후보는 그대로 둬요.");
            }}
          />
        ))}
    </Page>
    {reviewMode && (
      <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, borderTopWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            markPostReviewed(tripId, postId, alreadySaved.length ? "saved" : "skipped");
            goNext();
          }}
          style={{ flex: 1, minHeight: 50, borderRadius: 10, backgroundColor: ui.subtle, alignItems: "center", justifyContent: "center" }}
        >
          <Text style={{ fontSize: 15, fontWeight: "600", color: ui.ink }}>
            {alreadySaved.length ? "완료 · 다음 게시물" : "장소 없음 · 넘기기"}
          </Text>
        </Pressable>
        {selected.size > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => savePlaces([...selected], true)}
            style={{ flex: 1, minHeight: 50, borderRadius: 10, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: "#fff" }}>{`${selected.size}곳 저장 · 다음 ›`}</Text>
          </Pressable>
        )}
      </View>
    )}
    </View>
  );
}

