import { addressProgress, isConfirmed, nextToConfirm } from "../../../../addressCheck";
import { AddressBar, AddressRows } from "../../../../addressCheckUI";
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
import { Sheet } from "../../../../sheet";
import { Tick } from "../../../../tick";
import type { ExtractedCandidate } from "../../../../data";
import { nextPostToReview, reviewProgress } from "../../../../inspirationProgress";
export default function Inspiration() {
  const { tripId, postId, returnTo, date, review } = useTripParams();
  const { trips, confirmInstagram, addInspirationCandidate, markPostReviewed, mergePostCandidates, undoPostMerge } = useTrips();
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
  // Places made by merging here and not saved yet. Merging clears the ticks, so the next place can
  // be picked right away, and one button saves all of these at the end.
  const [mergedIds, setMergedIds] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ before: ExtractedCandidate[]; keepId: string; picked: string[] } | null>(null);
  const [adding, setAdding] = useState(false);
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
  const picked = availableCandidates.filter((c) => selected.has(c.id));
  const mergedPlaces = availableCandidates.filter((c) => mergedIds.has(c.id));
  // Merged places waiting to be saved go along with whatever is ticked, so none is left behind.
  const saveIds = [...new Set([...mergedPlaces, ...picked].map((c) => c.id))];
  const canUndo = !!undo && mergedPlaces.some((c) => c.id === undo.keepId);
  // Say where a name came from only when the list mixes sources.
  const mixedSources = new Set(availableCandidates.map((c) => c.kind)).size > 1;
  const checked = addressProgress(trip, postId);
  const toCheck = nextToConfirm(trip, postId);
  const openPlace = (placeId: string) =>
    router.push({
      pathname: "/trip/[tripId]/place/[placeId]",
      params: { tripId, placeId, postId, returnTo, date },
    });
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
      // Start with the first one still to check; the place screen then walks through the rest.
      const done = new Set(checked.places.filter(isConfirmed).map((p) => p.id));
      const first = ids.find((id) => !done.has(id)) || ids[0];
      if (first) openPlace(first);
    }
  }
  function merge(keepId: string) {
    const before = post!.candidates;
    const ids = picked.map((c) => c.id);
    const result = mergePostCandidates(tripId, postId, keepId, ids);
    setMergeOpen(false);
    setMessage(result.message);
    if (!result.ok) return;
    setUndo({ before, keepId, picked: ids });
    setMergedIds((old) => new Set([...[...old].filter((id) => !ids.includes(id)), keepId]));
    setSelected(new Set());
  }
  function takeBack() {
    if (!undo) return;
    const result = undoPostMerge(tripId, postId, undo.before);
    setMessage(result.ok ? "" : result.message);
    if (!result.ok) return;
    setMergedIds((old) => new Set([...old].filter((id) => id !== undo.keepId)));
    setSelected(new Set(undo.picked));
    setUndo(null);
  }
  const index = posts.findIndex((p) => p.id === postId);
  const bar = picked.length ? "pick" : mergedPlaces.length ? "merged" : reviewMode ? "review" : "";
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
    <Page>
      {reviewMode && (
        <View style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted }}>
              {`${index + 1} / ${posts.length}`}
            </Text>
            <Text style={{ fontSize: 16, color: ui.muted }}>{`남은 게시물 ${progress.left.filter((p) => p.id !== postId).length}개`}</Text>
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
          <Text style={[s.title, { marginBottom: 6 }]}>이 게시물에서 저장한 장소</Text>
          <AddressBar done={checked.done} total={checked.total} />
          {!!toCheck && checked.total > 1 && (
            <Action
              title={checked.done ? "이어서 주소 확인하기 →" : "주소 확인 시작하기 →"}
              tone="primary"
              onPress={() => openPlace(toCheck.id)}
            />
          )}
          <AddressRows places={checked.places} onPress={openPlace} />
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
            fontSize: 16,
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
          <Text style={[s.title, { marginBottom: 6 }]}>어디에 가고 싶나요?</Text>
          <P>
            {post.capture ? "화면 글자나 붙여 넣은 글" : "캡션"}에서 찾은 글이에요. 한 장소의 이름과 설명이 여러 줄로 나뉘어 있으면 함께
            골라 한 장소로 합치세요.
          </P>
        </>
      )}
      {availableCandidates.map((c) => {
        const on = selected.has(c.id);
        const merged = mergedIds.has(c.id);
        return (
          <Pressable
            key={c.id}
            accessibilityRole="checkbox"
            accessibilityLabel={c.name}
            accessibilityState={{ checked: on }}
            onPress={() => {
              setMessage("");
              setSelected((current) => {
                const next = new Set(current);
                if (next.has(c.id)) next.delete(c.id);
                else next.add(c.id);
                return next;
              });
            }}
            style={{
              flexDirection: "row",
              gap: 12,
              minHeight: 54,
              marginHorizontal: -20,
              paddingHorizontal: 20,
              paddingVertical: 13,
              borderBottomWidth: 1,
              borderColor: ui.line,
              backgroundColor: on ? ui.lemon : "transparent",
            }}
          >
            <Tick on={on} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, lineHeight: 26, fontWeight: on || merged ? "700" : "400", color: ui.ink }}>
                {c.name}
              </Text>
              {mixedSources && (
                <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 }}>{candidateSource(c)}</Text>
              )}
              {!!c.description ? (
                <Text numberOfLines={3} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 }}>
                  {c.description}
                </Text>
              ) : !!c.evidence && (
                <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 }}>
                  화면 글자 “{c.evidence}”
                </Text>
              )}
            </View>
            {merged && (
              <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 2, borderRadius: 99, backgroundColor: ui.lemon, borderWidth: 1.5, borderColor: ui.ink }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>합침</Text>
              </View>
            )}
          </Pressable>
        );
      })}
      {!!availableCandidates.length && !adding && (
        <Action title="+ 빠진 장소 직접 적기" tone="link" onPress={() => setAdding(true)} />
      )}
      {(adding || !availableCandidates.length) && (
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
          title={manualNames.length > 1 ? `${manualNames.length}곳 저장` : reviewMode ? "이 이름으로 저장" : "이 이름으로 저장하고 주소 확인"}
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
      )}
      {!!message && !bar && (
        <Text
          accessibilityRole="alert"
          style={{
            fontSize: 16,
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
    <Sheet visible={mergeOpen && picked.length >= 2} title="어느 게 장소 이름인가요?" onClose={() => setMergeOpen(false)}>
      <P>이름을 누르면 바로 합쳐져요. 나머지 글은 그 장소의 메모로 들어가요.</P>
      <View style={{ gap: 10 }}>
        {picked.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${c.name} 장소 이름으로 합치기`}
            onPress={() => merge(c.id)}
            style={({ pressed }) => ({
              minHeight: 54,
              justifyContent: "center",
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: pressed ? ui.ink : ui.line,
              backgroundColor: pressed ? ui.lemon : ui.surface,
            })}
          >
            <Text numberOfLines={2} style={{ fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink }}>{c.name}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
    {!!bar && (
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, borderTopWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }}>
        {bar === "review" && !!message && <Text accessibilityRole="alert" style={barText}>{message}</Text>}
        {bar === "pick" && (
          <BarHead
            text={message || (picked.length === 1 ? "1개 골랐어요. 설명 줄도 고르면 합칠 수 있어요." : `${picked.length}개 골랐어요`)}
            action="선택 해제"
            onPress={() => {
              setMessage("");
              setSelected(new Set());
            }}
          />
        )}
        {bar === "merged" && (
          <BarHead
            text={message || `합친 장소 ${mergedPlaces.length}곳이 있어요. 다른 장소도 이어서 고르세요.`}
            action={canUndo ? "되돌리기" : ""}
            onPress={takeBack}
          />
        )}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {bar === "review" && (
            <BarButton
              title={alreadySaved.length ? "완료 · 다음 게시물" : "장소 없음 · 넘기기"}
              onPress={() => {
                markPostReviewed(tripId, postId, alreadySaved.length ? "saved" : "skipped");
                goNext();
              }}
            />
          )}
          {bar === "pick" && picked.length >= 2 && (
            <BarButton title="한 장소로 합치기" tone="lemon" onPress={() => setMergeOpen(true)} />
          )}
          {bar === "pick" && (
            <BarButton
              title={
                reviewMode
                  ? `${saveIds.length}곳 저장 · 다음 ›`
                  : saveIds.length === 1
                    ? "저장하고 주소 확인 →"
                    : picked.length === 1
                      ? `${saveIds.length}곳 저장하고 주소 확인 →`
                      : `${saveIds.length}곳 따로 저장`
              }
              tone="dark"
              onPress={() => savePlaces(saveIds, true)}
            />
          )}
          {bar === "merged" && (
            <BarButton
              title={
                reviewMode
                  ? `합친 ${mergedPlaces.length}곳 저장 · 다음 ›`
                  : mergedPlaces.length === 1
                    ? "저장하고 주소 확인 →"
                    : `합친 ${mergedPlaces.length}곳 저장하고 주소 확인 →`
              }
              tone="dark"
              onPress={() => savePlaces(saveIds, true)}
            />
          )}
        </View>
      </View>
    )}
    </View>
  );
}

const barText = { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: "600", color: ui.ink } as const;
function BarHead({ text, action, onPress }: { text: string; action: string; onPress: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 32, marginBottom: 8 }}>
      <Text accessibilityLiveRegion="polite" style={barText}>{text}</Text>
      {!!action && (
        <Pressable accessibilityRole="button" hitSlop={10} onPress={onPress}>
          <Text style={{ fontSize: 16, color: ui.muted, textDecorationLine: "underline" }}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}
function BarButton({ title, tone, onPress }: { title: string; tone?: "dark" | "lemon"; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 52,
        paddingHorizontal: 8,
        borderRadius: 12,
        borderWidth: tone === "lemon" ? 1.5 : 0,
        borderColor: ui.ink,
        backgroundColor: tone === "dark" ? ui.ink : tone === "lemon" ? ui.lemon : ui.subtle,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 17, fontWeight: "700", color: tone === "dark" ? "#fff" : ui.ink }}>{title}</Text>
    </Pressable>
  );
}
