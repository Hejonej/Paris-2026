import { placeText } from "../../../../placeText";
import React, { useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import { useRouter } from "expo-router";
import { Page, H, P, Label, Action, Field, s } from "../../../../ui";
import { useTripParams } from "../../../../route";
import { useTrips } from "../../../../store";
import { instagramUrl } from "../../../../instagram";
import { nextStep, reviewPost } from "../../../../inspirationProgress";
import { ui } from "../../../../theme";
export default function Inspiration() {
  const { tripId, postId, returnTo, date } = useTripParams();
  const {
    trips,
    confirmInstagram,
    addInspirationCandidate,
    skipCandidates,
    finishPost,
  } = useTrips();
  const trip = trips.find((t) => t.id === tripId);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  if (!post)
    return (
      <Page>
        <H>게시물을 찾을 수 없어요</H>
      </Page>
    );
  const review = reviewPost(trip, post);
  const alreadySaved = review.saved;
  const availableCandidates = review.remaining;
  const total = review.saved.length + review.remaining.length;
  // Where to continue once this post has nothing left to choose.
  const after = nextStep(trip, postId);
  const openPlace = (placeId: string) =>
    router.push({
      pathname: "/trip/[tripId]/place/[placeId]",
      params: { tripId, returnTo, date, placeId, postId },
    });
  const openNextPost = (nextPostId: string) =>
    router.replace({
      pathname: "/trip/[tripId]/inspiration/[postId]",
      params: { tripId, postId: nextPostId, returnTo, date },
    });
  // confirmAddress: open the first saved place to check its address now.
  // Otherwise keep the places as unverified candidates and stay on this post.
  function savePlaces(candidateIds: string[], confirmAddress = true) {
    const result = confirmInstagram(
      tripId,
      candidateIds.map((candidateId) => ({ postId, candidateId })),
    );
    setMessage(result.message);
    if (result.ok) {
      setSelected(new Set());
      const ids = result.placeIds || [];
      if (confirmAddress && ids.length) openPlace(ids[0]);
    }
  }
  const continueAction =
    review.unconfirmed.length > 0
      ? {
          title:
            `주소 확인 이어가기 · ${placeText(review.unconfirmed[0].name)} 외 ${review.unconfirmed.length - 1}곳 →`.replace(
              " 외 0곳",
              "",
            ),
          onPress: () => openPlace(review.unconfirmed[0].id),
        }
      : !review.remaining.length && after.kind !== "done" && !after.samePost
        ? {
            title: `다음 게시물 · ${after.post.name} →`,
            onPress: () => openNextPost(after.post.id),
          }
        : undefined;
  return (
    <Page>
      <Label>Instagram에서 발견</Label>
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
      <P>장소를 골라 주소를 확인하세요. 일정은 나중에 AI가 제안해요.</P>
      <Text
        accessibilityLabel="이 게시물 진행 상태"
        style={{
          fontSize: 13,
          lineHeight: 20,
          color: ui.muted,
          marginBottom: 12,
        }}
      >
        {review.status === "done"
          ? `정리 완료 · 주소 확인 ${review.confirmed.length}곳${review.skipped.length ? ` · 장소 아님 ${review.skipped.length}개` : ""}`
          : `장소 ${total}개 중 주소 확인 ${review.confirmed.length} · 확인 대기 ${review.unconfirmed.length} · 미선택 ${review.remaining.length}${review.skipped.length ? ` · 장소 아님 ${review.skipped.length}` : ""}`}
      </Text>
      {!!continueAction && selected.size === 0 && (
        <Action
          title={continueAction.title}
          tone="primary"
          onPress={continueAction.onPress}
        />
      )}
      {!!alreadySaved.length && (
        <View style={{ marginBottom: 14 }}>
          <Text style={s.title}>이 게시물에서 저장한 장소</Text>
          {alreadySaved.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`${placeText(p.name)} 위치 확인`}
              onPress={() => openPlace(p.id)}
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
      <Action
        title="Instagram 원본 보기 ↗"
        tone="link"
        onPress={() => {
          const url = instagramUrl(post.url);
          if (url)
            Linking.openURL(url).catch(() =>
              setMessage("원본 링크를 열지 못했어요."),
            );
        }}
      />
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
            "내보내기 파일에 캡션이 없어요. 원본을 확인하고 장소 후보를 직접 추가할 수 있어요."}
        </Text>
      )}
      {!!availableCandidates.length && (
        <>
          <Text style={s.title}>어디에 가고 싶나요?</Text>
          <P>
            아래 이름은 캡션에서 찾은 제안이에요. 실제 장소만 고르고, 아닌
            이름은 ‘장소 아님’으로 넘기세요.
          </P>
          {availableCandidates.length > 2 && (
            <View style={{ flexDirection: "row", gap: 20 }}>
              <Action
                title={
                  selected.size === availableCandidates.length
                    ? "선택 해제"
                    : `${availableCandidates.length}개 모두 선택`
                }
                tone="link"
                onPress={() =>
                  setSelected(
                    selected.size === availableCandidates.length
                      ? new Set()
                      : new Set(availableCandidates.map((c) => c.id)),
                  )
                }
              />
            </View>
          )}
        </>
      )}
      {availableCandidates.map((c) => (
        <View
          key={c.id}
          style={{
            flexDirection: "row",
            alignItems: "center",
            borderBottomWidth: 1,
            borderColor: ui.line,
          }}
        >
          <Pressable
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
            style={{ flex: 1, minHeight: 54, paddingVertical: 12 }}
          >
            <Text style={{ fontSize: 16, color: ui.ink }}>
              {selected.has(c.id) ? "☑" : "□"} {c.name}
            </Text>
            <Text style={{ fontSize: 13, color: ui.muted, marginTop: 5 }}>
              {c.kind === "manual"
                ? "직접 추가"
                : c.kind === "mention"
                  ? "@mention에서 발견"
                  : "캡션에서 발견"}{" "}
              · 위치 확인 필요
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${c.name} 장소 아님`}
            onPress={() => {
              setSelected((current) => {
                const next = new Set(current);
                next.delete(c.id);
                return next;
              });
              setMessage(skipCandidates(tripId, postId, [c.id], true).message);
            }}
            style={{
              minHeight: 44,
              paddingHorizontal: 8,
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 13, color: ui.muted }}>장소 아님</Text>
          </Pressable>
        </View>
      ))}
      {!!review.skipped.length && (
        <View style={{ marginTop: 4 }}>
          <Action
            title={`장소 아님 ${review.skipped.length}개 ${showSkipped ? "접기" : "보기"}`}
            tone="link"
            onPress={() => setShowSkipped(!showSkipped)}
          />
          {showSkipped &&
            review.skipped.map((c) => (
              <View
                key={c.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  minHeight: 44,
                  borderBottomWidth: 1,
                  borderColor: ui.line,
                }}
              >
                <Text style={{ flex: 1, fontSize: 14, color: ui.muted }}>
                  {c.name}
                </Text>
                <Action
                  title="되돌리기"
                  tone="link"
                  onPress={() =>
                    setMessage(
                      skipCandidates(tripId, postId, [c.id], false).message,
                    )
                  }
                />
              </View>
            ))}
        </View>
      )}
      <View style={{ marginVertical: 20 }}>
        <Label>누락된 장소 직접 추가</Label>
        <Field
          accessibilityLabel="게시물의 장소 이름"
          value={manual}
          onChangeText={setManual}
          maxLength={90}
          placeholder="원본에서 확인한 장소 이름"
        />
        <Action
          title="이 이름으로 저장하고 위치 확인"
          secondary
          disabled={!manual.trim()}
          onPress={() => {
            const result = addInspirationCandidate(tripId, postId, manual);
            setMessage(result.message);
            if (result.ok && result.candidateId) {
              setManual("");
              savePlaces([result.candidateId]);
            }
          }}
        />
      </View>
      {selected.size > 0 && (
        <>
          <Action
            title={
              selected.size === 1
                ? "저장하고 위치 확인 →"
                : `${selected.size}곳 저장하고 주소 확인 시작 →`
            }
            tone="primary"
            onPress={() => savePlaces([...selected])}
          />
          <Action
            title={`${selected.size}곳 후보로만 저장 · 주소는 나중에`}
            tone="secondary"
            onPress={() => savePlaces([...selected], false)}
          />
        </>
      )}
      {selected.size === 0 &&
        (availableCandidates.length > 0 ||
          (!alreadySaved.length && review.status !== "done")) && (
          <Action
            title={
              availableCandidates.length
                ? `나머지 ${availableCandidates.length}개는 장소 아님 · 고르기 완료`
                : "장소 없음 · 고르기 완료"
            }
            tone="link"
            onPress={() => {
              const r = finishPost(
                tripId,
                postId,
                availableCandidates.map((c) => c.id),
              );
              setMessage(r.message);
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
      <Action
        title="가져온 게시물 목록"
        tone="link"
        onPress={() =>
          router.dismissTo({
            pathname: "/trip/[tripId]/(tabs)/candidates",
            params: { tripId, section: "inspiration", returnTo, date },
          })
        }
      />
      <Action
        title="저장한 장소 목록 보기"
        tone="link"
        onPress={() =>
          router.dismissTo({
            pathname: "/trip/[tripId]/(tabs)/candidates",
            params: { tripId, section: "places", returnTo, date },
          })
        }
      />
    </Page>
  );
}
