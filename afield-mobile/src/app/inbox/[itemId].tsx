import { guessTripCity, multiCity, suggestTrip } from "../../tripCity";
import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Linking, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Page, Action, Field } from "../../ui";
import { ui } from "../../theme";
import { localToday } from "../../planner";
import { useInbox } from "../../inboxStore";
import { useTrips } from "../../store";
import { itemStatus, pendingCandidates } from "../../inbox";
import { platformLabel, postLink } from "../../capture";
import { pickCapture } from "../../captureMedia";
import { extractInboxItem } from "../../inboxRun";
import { MediaStrip, candidateSource } from "../../captureUI";
import { Chip } from "../../inboxUI";
import { routeValue } from "../../route";
import { shoppingList } from "../../shopping";
import { ShoppingRow, ProductReview, readProducts } from "../../shoppingUI";
import type { ProductDraft } from "../../shopping";

const hint = {
  link_only:
    "이 앱은 링크만 넘겨줬어요. Afield는 SNS 페이지를 대신 열어 읽지 않아요. 장소가 보이는 화면을 스크린샷으로 추가하면 찾아 드려요.",
  title: "제목만 받았어요. 제목에 장소가 없으면 본문이나 영상 화면을 스크린샷으로 추가해 주세요.",
  text: "",
  screen: "",
};

export default function InboxItemScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ itemId?: string; tripId?: string }>();
  const itemId = routeValue(params.itemId);
  // Opened from a trip's capture screen: save to that trip unless the traveler picks another.
  const fromTrip = routeValue(params.tripId);
  const inbox = useInbox();
  const { trips } = useTrips();
  const live = trips.filter((t) => !t.deletedAt);
  const item = inbox.state.items.find((i) => i.id === itemId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<string>("library");
  const [area, setArea] = useState("");
  const [name, setName] = useState("");
  const [product, setProduct] = useState("");
  const [drafts, setDrafts] = useState<ProductDraft[] | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const locked = useRef(false);
  const seen = useRef(new Set<string>());
  const pending = item ? pendingCandidates(item) : [];
  const pendingKey = pending.map((c) => c.id).join("|");
  // New candidates (extraction, manual add) start selected; decided ones drop out.
  useEffect(() => {
    setSelected((old) => {
      const next = new Set<string>();
      for (const c of pending) if (old.has(c.id) || !seen.current.has(c.id)) next.add(c.id);
      for (const c of pending) seen.current.add(c.id);
      return next;
    });
  }, [pendingKey]);
  // Save to the trip whose city this post names (decided 12-19: no extra choice when it's clear).
  const autoTarget = useRef("");
  useEffect(() => {
    if (!item || autoTarget.current === item.id) return;
    autoTarget.current = item.id;
    const guess = suggestTrip(
      live,
      localToday(),
      item.post.name,
      item.post.caption,
      item.post.capture?.screenText,
    );
    setTarget((fromTrip && live.some((t) => t.id === fromTrip) ? fromTrip : guess) || "library");
  }, [item?.id, live.length]);
  if (!item)
    return (
      <Page>
        <Text style={{ color: ui.muted }}>보관함 항목을 찾을 수 없어요.</Text>
        <Action title="보관함으로" tone="secondary" onPress={() => router.replace("/inbox")} />
      </Page>
    );
  const current = item;
  const link = postLink(current.post);
  const chosen = pending.filter((c) => selected.has(c.id)).map((c) => c.id);
  const targetName = target === "library" ? "내 보관함" : live.find((t) => t.id === target)?.name || "여행";
  const targetTrip = target === "library" ? undefined : live.find((t) => t.id === target);
  // A multi-city chapter: hint only the city this post talks about, never just the first city.
  const tripCity = !targetTrip
    ? ""
    : multiCity(targetTrip)
      ? guessTripCity(targetTrip, current.post.name, current.post.caption, current.post.capture?.screenText)
      : targetTrip.city;
  // Products from this post go to the trip chosen below (or no trip), sold where the post says.
  const shopOpts = { where: area.trim() || tripCity, tripId: targetTrip?.id };
  const postShopping = shoppingList(inbox.state).filter((x) => x.sourceItemId === current.id);
  const nextItem = inbox.state.items.find((i) => i.id !== current.id && itemStatus(i) === "to_review");

  async function addScreens() {
    if (locked.current) return;
    locked.current = true;
    setMessage("");
    try {
      setBusy("선택한 파일 저장 중");
      const picked = await pickCapture(setBusy);
      if (!picked) return;
      const r = inbox.attachMedia(current.id, picked);
      if (!r.ok) return setMessage(r.message);
      const fresh = inbox.state.items.find((i) => i.id === current.id) || current;
      const withMedia = { ...fresh, post: { ...fresh.post, capture: { kind: picked.kind, media: picked.media, note: "", createdAt: "", extraction: { status: "not_requested" as const } } } };
      const result = await extractInboxItem(withMedia, area || tripCity, inbox.applyExtraction, setBusy);
      setMessage(result.message);
    } catch (e) {
      setMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "파일을 읽지 못했어요.");
    } finally {
      locked.current = false;
      setBusy("");
    }
  }
  async function rerun() {
    if (locked.current) return;
    locked.current = true;
    try {
      const result = await extractInboxItem(current, area || tripCity, inbox.applyExtraction, setBusy);
      setMessage(result.message);
    } finally {
      locked.current = false;
      setBusy("");
    }
  }
  async function findProducts() {
    const media = current.post.capture?.media || [];
    if (locked.current || !media.length) return;
    locked.current = true;
    setMessage("");
    try {
      const r = await readProducts(media, shopOpts.where, setBusy);
      setMessage(r.message);
      setDrafts(r.drafts.length ? r.drafts : null);
    } finally {
      locked.current = false;
      setBusy("");
    }
  }
  function save() {
    const r =
      target === "library" ? inbox.toLibrary(current.id, chosen, area) : inbox.toTrip(current.id, chosen, target);
    setMessage(r.message);
  }
  const decided = current.decisions
    .map((d) => ({ d, c: current.post.candidates.find((c) => c.id === d.candidateId) }))
    .filter((x) => x.c);
  const extraction = current.post.capture?.extraction;
  return (
    <Page>
      <Text style={{ fontSize: 16, color: ui.muted }}>
        {platformLabel(current.post.platform)} · {current.via === "share" ? "공유로 받음" : "붙여넣기"} ·{" "}
        {current.receivedAt.slice(0, 10)}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: "700", color: ui.ink, marginTop: 4 }}>{current.post.name}</Text>
      {!!link && <Action title="원본 열기" tone="link" onPress={() => Linking.openURL(link)} />}
      {!!current.post.caption && current.post.caption !== current.post.name && (
        <Text numberOfLines={6} style={{ fontSize: 16, color: ui.muted, lineHeight: 22, marginBottom: 6 }}>
          {current.post.caption}
        </Text>
      )}
      {!!hint[current.readable] && (
        <Text style={{ fontSize: 16, color: ui.ink, lineHeight: 22, backgroundColor: ui.subtle, padding: 10, borderRadius: 8, marginVertical: 6 }}>
          {hint[current.readable]}
        </Text>
      )}
      {!!current.post.capture?.media.length && <MediaStrip media={current.post.capture.media} />}
      {extraction && extraction.status !== "done" && extraction.status !== "not_requested" && (
        <Text style={{ fontSize: 16, color: ui.danger, marginVertical: 4 }}>{extraction.message || "인식하지 못했어요."}</Text>
      )}
      <View style={{ flexDirection: "row", gap: 16 }}>
        <Action
          title={current.post.capture ? "스크린샷 다시 선택" : "스크린샷·화면 녹화 추가"}
          tone={current.readable === "link_only" ? undefined : "link"}
          disabled={!!busy}
          onPress={addScreens}
        />
        {!!current.post.capture?.media.length && extraction?.status !== "done" && (
          <Action title="다시 인식" tone="link" disabled={!!busy} onPress={rerun} />
        )}
      </View>
      {!!busy && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 8 }}>
          <ActivityIndicator />
          <Text style={{ fontSize: 16, color: ui.muted }}>{busy}</Text>
        </View>
      )}

      <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, marginTop: 14 }}>
        장소 후보 {pending.length ? `· 확인할 ${pending.length}곳` : ""}
      </Text>
      {!pending.length && (
        <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>
          {current.post.candidates.length ? "모든 후보를 정리했어요." : "아직 찾은 장소가 없어요. 스크린샷을 추가하거나 직접 입력해 주세요."}
        </Text>
      )}
      {pending.length > 1 && (
        <Action
          title={chosen.length === pending.length ? "선택 해제" : "모두 선택"}
          tone="link"
          onPress={() => setSelected(chosen.length === pending.length ? new Set() : new Set(pending.map((c) => c.id)))}
        />
      )}
      {pending.map((c) => {
        const on = selected.has(c.id);
        return (
          <Pressable
            key={c.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => {
              const next = new Set(selected);
              on ? next.delete(c.id) : next.add(c.id);
              setSelected(next);
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: ui.line }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 4,
                borderWidth: 1.5,
                borderColor: on ? ui.ink : ui.muted,
                backgroundColor: on ? ui.ink : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {on && <Text style={{ color: ui.surface, fontSize: 16, fontWeight: "700" }}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, color: ui.ink }}>{c.name}</Text>
              <Text style={{ fontSize: 16, color: ui.muted }}>
                {candidateSource(c)}
                {c.confidence === "low" && c.kind !== "screen" ? " · 불확실" : ""}
                {c.evidence ? ` · “${c.evidence}”` : ""}
              </Text>
            </View>
          </Pressable>
        );
      })}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <Field
            accessibilityLabel="장소 직접 추가"
            placeholder="장소 직접 추가"
            value={name}
            onChangeText={setName}
            maxLength={90}
            style={{ marginBottom: 0, minHeight: 42 }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={name.trim().length < 2}
          onPress={() => {
            const r = inbox.addCandidate(current.id, name);
            setMessage(r.message);
            if (r.ok) setName("");
          }}
          style={{ minHeight: 42, paddingHorizontal: 14, justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: ui.line, opacity: name.trim().length < 2 ? 0.4 : 1 }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>추가</Text>
        </Pressable>
      </View>

      {pending.length > 0 && (
        <>
          <Text style={{ fontSize: 16, color: ui.muted, marginTop: 16, marginBottom: 6 }}>저장할 곳</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Chip label="내 보관함 (여행 미정)" selected={target === "library"} onPress={() => setTarget("library")} />
            {live.map((t) => (
              <Chip key={t.id} label={t.name} selected={target === t.id} onPress={() => setTarget(t.id)} />
            ))}
          </View>
          {target === "library" && (
            <Field
              accessibilityLabel="지역"
              placeholder="지역 (선택) · 예: 도쿄, 멜버른"
              value={area}
              onChangeText={setArea}
              maxLength={80}
              style={{ marginTop: 10, marginBottom: 0, minHeight: 42 }}
            />
          )}
          <Action
            title={chosen.length ? `${chosen.length}곳 → ${targetName}에 저장` : "저장할 장소를 골라 주세요"}
            tone="primary"
            disabled={!chosen.length || !!busy}
            onPress={save}
          />
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
            <Action
              title={`선택한 ${chosen.length}개는 쇼핑템으로`}
              tone="link"
              disabled={!chosen.length}
              onPress={() => setMessage(inbox.shopCandidates(current.id, chosen, shopOpts).message)}
            />
            <Action
              title="장소 아님"
              tone="link"
              disabled={!chosen.length}
              onPress={() => setMessage(inbox.reject(current.id, chosen).message)}
            />
          </View>
          {target !== "library" && (
            <Text style={{ fontSize: 16, color: ui.muted }}>
              여행의 ‘가고 싶은 곳’에 주소 미확인으로 들어가요. 주소 확인과 일정은 나중에 해도 돼요.
            </Text>
          )}
        </>
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginTop: 10 }}>
          {message}
        </Text>
      )}
      <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, marginTop: 20 }}>
        쇼핑템 {postShopping.length ? `· ${postShopping.length}개` : ""}
      </Text>
      {!postShopping.length && (
        <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4, lineHeight: 22 }}>
          쇼핑템 추천 게시물이면 상품을 여기 적어 두세요. 보관함 ‘쇼핑템’에서 구매완료로 체크할 수 있어요.
        </Text>
      )}
      {!!current.post.capture?.media.length && !drafts && (
        <Action title="이 스크린샷에서 쇼핑템 찾기" tone="link" disabled={!!busy} onPress={findProducts} />
      )}
      {drafts && (
        <ProductReview
          drafts={drafts}
          media={current.post.capture?.media || []}
          onCancel={() => setDrafts(null)}
          onAdd={(chosen) => {
            setMessage(inbox.addProducts(chosen, current.post.capture?.media || [], { ...shopOpts, sourceItemId: current.id }).message);
            setDrafts(null);
          }}
        />
      )}
      {postShopping.map((x) => (
        <View key={x.id} style={{ borderBottomWidth: 1, borderBottomColor: ui.line }}>
          <ShoppingRow
            item={x}
            tripName={live.find((t) => t.id === x.tripId)?.name}
            onToggle={() => setMessage(inbox.setBought(x.id, !x.boughtAt).message)}
            onPress={() => router.push({ pathname: "/inbox", params: { tab: "shopping" } })}
          />
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <Field
            accessibilityLabel="쇼핑템 직접 추가"
            placeholder="쇼핑템 추가 · 예: 이솝 핸드크림"
            value={product}
            onChangeText={setProduct}
            maxLength={90}
            style={{ marginBottom: 0, minHeight: 42 }}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!product.trim()}
          onPress={() => {
            const r = inbox.addShopping({ name: product, sourceItemId: current.id, ...shopOpts });
            setMessage(r.message);
            if (r.ok) setProduct("");
          }}
          style={{ minHeight: 42, paddingHorizontal: 14, justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: ui.line, opacity: !product.trim() ? 0.4 : 1 }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>담기</Text>
        </Pressable>
      </View>
      {!pending.length && nextItem && (
        <Action
          title="다음 게시물 확인"
          tone="primary"
          onPress={() => router.replace({ pathname: "/inbox/[itemId]", params: { itemId: nextItem.id } })}
        />
      )}

      {decided.length > 0 && (
        <>
          <Text style={{ fontSize: 16, color: ui.muted, marginTop: 18, marginBottom: 4 }}>정리한 후보</Text>
          {decided.map(({ d, c }) => (
            <View key={d.candidateId} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6, gap: 8 }}>
              <Text style={{ flex: 1, fontSize: 16, color: d.target === "rejected" ? ui.muted : ui.ink }}>{c!.name}</Text>
              <Text style={{ fontSize: 16, color: ui.muted }}>
                {d.target === "rejected" ? "장소 아님" : d.target === "library" ? "내 보관함" : live.find((t) => t.id === d.tripId)?.name || "여행"}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setMessage(inbox.undo(current.id, d.candidateId).message)} style={{ minHeight: 32, justifyContent: "center", paddingHorizontal: 6 }}>
                <Text style={{ fontSize: 16, color: ui.blue }}>되돌리기</Text>
              </Pressable>
            </View>
          ))}
        </>
      )}
      <View style={{ flexDirection: "row", gap: 16, marginTop: 18 }}>
        <Action
          title={current.archivedAt ? "다시 확인할 목록으로" : "이 게시물 정리 완료"}
          tone="link"
          onPress={() => setMessage(inbox.archive(current.id, !current.archivedAt).message)}
        />
        <Action
          title="보관함에서 지우기"
          tone="link"
          onPress={() => {
            inbox.remove(current.id);
            router.replace({ pathname: "/inbox", params: { notice: "보관함에서 지웠어요. 이미 저장한 장소는 그대로 있어요." } });
          }}
        />
      </View>
    </Page>
  );
}
