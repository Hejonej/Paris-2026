import { addressProgress, isConfirmed, nextToConfirm } from "../../../../addressCheck";
import { AddressBar, AddressRows } from "../../../../addressCheckUI";
import React, { useEffect, useRef, useState } from "react";
import { PostStatus } from "../../../../postStatus";
import { View, Text, Pressable, Linking, ActivityIndicator } from "react-native";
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
import { useOptionalInbox } from "../../../../inboxStore";
import { tripPostItem, pendingCandidates } from "../../../../inbox";
import { readTripPost, readableTripPost } from "../../../../inboxRun";
import { Row, SectionTitle, SheetLine, tipWhere } from "../../../../readingUI";
import { ShoppingRow } from "../../../../shoppingUI";
import { shoppingList } from "../../../../shopping";
import { tipList } from "../../../../postReading";
import type { ReadProduct } from "../../../../postReading";
import { placeKey } from "../../../../capture";
import { guessTripCity, multiCity } from "../../../../tripCity";
import { Ionicons } from "@expo/vector-icons";
import { nextPostToReview, nextPostsToReview, reviewProgress } from "../../../../inspirationProgress";
type Fix = { kind: "place"; id: string; name: string } | { kind: "product"; p: ReadProduct } | null;

// Remounts per post, so ticks and a running read never carry over to the next one.
export default function InspirationScreen() {
  const { postId } = useTripParams();
  return <Inspiration key={postId} />;
}
function Inspiration() {
  const { tripId, postId, returnTo, date, review } = useTripParams();
  const { trips, confirmInstagram, addInspirationCandidate, markPostReviewed, mergePostCandidates, undoPostMerge, setPlaceNote } = useTrips();
  const inbox = useOptionalInbox();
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
  // Where picked caption rows go. Not every saved post is about places.
  const [saveAs, setSaveAs] = useState<"place" | "product" | "tip">("place");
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
  // 장소 · 살 것 · 꿀팁 from the post reader (same as the share inbox). The caption lines stay one tap away.
  const item = inbox && post ? tripPostItem(inbox.state, tripId, postId) : undefined;
  const [off, setOff] = useState<Set<string>>(new Set());
  const [lines, setLines] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [sortError, setSortError] = useState("");
  const [fix, setFix] = useState<Fix>(null);
  const reading = useRef(false);
  const tried = useRef("");
  const readAt = item?.reading?.at || "";
  const screenAt = post?.capture?.extraction.status === "done" ? post.capture.extraction.at || "" : "";
  const seenBefore = !!post?.reviewed || !!trip?.importedPlaces?.some((p) => p.sourcePostIds.includes(postId));
  const city = !trip ? "" : multiCity(trip) ? guessTripCity(trip, post?.name, post?.caption, post?.capture?.screenText) : trip.city;
  async function sort() {
    if (!inbox || !post || reading.current) return;
    reading.current = true;
    setSorting(true);
    setSortError("");
    const r = await readTripPost(tripId, post, city, inbox);
    reading.current = false;
    setSorting(false);
    setOff(new Set());
    if (r.ok) setLines(false);
    setSortError(r.message);
  }
  // Only the open post is read: once when it is new, and again after a screenshot added words.
  useEffect(() => {
    if (!inbox?.ready || inbox.failed || !post || !readableTripPost(post)) return;
    const newWords = !!screenAt && screenAt > readAt;
    if (newWords ? tried.current === screenAt : !!readAt || seenBefore || !!tried.current) return;
    tried.current = screenAt || "caption";
    void sort();
  }, [inbox?.ready, screenAt]);
  // Going through posts one by one: read the next two while this one is looked at, never the whole list.
  const readAhead = useRef(false);
  useEffect(() => {
    if (!reviewMode || !inbox?.ready || inbox.failed || !trip || sorting || readAhead.current) return;
    if (post && readableTripPost(post) && !readAt && !seenBefore && !sortError) return;
    readAhead.current = true;
    for (const next of nextPostsToReview(trip, postId, 2)) {
      if (!readableTripPost(next) || tripPostItem(inbox.state, tripId, next.id)?.reading) continue;
      const nextCity = multiCity(trip) ? guessTripCity(trip, next.name, next.caption, next.capture?.screenText) : trip.city;
      void readTripPost(tripId, next, nextCity, inbox);
    }
  }, [reviewMode, inbox?.ready, sorting, readAt, sortError]);
  if (!post)
    return (
      <Page>
        <H>게시물을 찾을 수 없어요</H>
      </Page>
    );
  const alreadySaved =
    trip?.importedPlaces?.filter((p) => p.sourcePostIds.includes(postId)) || [];
  const boughtHere = item && inbox ? shoppingList(inbox.state).filter((x) => x.sourceItemId === item.id) : [];
  const tipsHere = item && inbox ? tipList(inbox.state).filter((t) => t.sourceItemId === item.id) : [];
  const availableCandidates = post.candidates.filter(
    (c) =>
      !alreadySaved.some((p) => p.name === c.name) &&
      !boughtHere.some((x) => x.name === c.name) &&
      !tipsHere.some((t) => t.text.split("\n")[0] === c.name),
  );
  const savedAny = !!alreadySaved.length || !!boughtHere.length || !!tipsHere.length;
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
  // Things to buy and tips: just the ticked rows (or, with none ticked, every merged one), so a post
  // that mixes kinds is saved kind by kind. Stays here until the traveler moves on.
  const lineRows = picked.length ? picked : mergedPlaces;
  function saveLineRows(kind: "product" | "tip") {
    if (!inbox || !post || !lineRows.length) return;
    const target = inbox.openTripPost(tripId, post);
    if (!target) return setMessage("보관함을 불러오지 못해 저장하지 못했어요. 앱을 닫았다가 다시 열어 주세요.");
    const r = inbox.saveLines(target.id, kind, lineRows, { tripId, city });
    if (!r.ok) return setMessage(r.message);
    const n = kind === "product" ? r.products || 0 : r.tips || 0;
    if (n && !alreadySaved.length) markPostReviewed(tripId, postId, "saved");
    setSelected(new Set());
    setMergedIds((old) => new Set([...old].filter((id) => !lineRows.some((c) => c.id === id))));
    setUndo(null);
    setMessage(n ? `${kind === "product" ? "살 것" : "꿀팁"} ${n}개 저장했어요.` : "이미 저장돼 있어요.");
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
  const savedKeys = alreadySaved.map((p) => placeKey(p.name));
  const isSaved = (name: string) => {
    const k = placeKey(name);
    return savedKeys.some((s) => s === k || (k.length >= 4 && s.includes(k)));
  };
  const fresh = item?.reading && !item.reading.savedAt ? item.reading : undefined;
  const sorted = !!fresh && !lines;
  const foundPlaces = fresh ? pendingCandidates(item!).filter((c) => !isSaved(c.name)) : [];
  const foundProducts = (fresh?.products || []).filter(
    (p) => !off.has(p.id + ":moved") && !boughtHere.some((x) => placeKey(x.brand + x.name) === placeKey(p.brand + p.name)),
  );
  const foundTips = (fresh?.tips || []).filter((t) => !tipsHere.some((x) => placeKey(x.text) === placeKey(t.text)));
  const keptPlaces = foundPlaces.filter((c) => !off.has(c.id));
  const keptProducts = foundProducts.filter((p) => !off.has(p.id));
  const keptTips = foundTips.filter((t) => !off.has(t.id));
  const keptTotal = keptPlaces.length + keptProducts.length + keptTips.length;
  const foundTotal = foundPlaces.length + foundProducts.length + foundTips.length;
  const flip = (id: string) => {
    setMessage("");
    setOff((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  function saveSorted() {
    if (!inbox || !item || !keptTotal) return;
    const kept = new Set(keptPlaces.map((c) => placeKey(c.name)));
    const has = (name: string) => kept.has(placeKey(name)) || isSaved(name);
    const r = inbox.saveReading(item.id, {
      products: keptProducts,
      // Advice about a place that is not being saved is kept with the city, so it still shows up.
      tips: keptTips.map((t) => (t.kind === "place" && !has(t.place) ? { ...t, kind: "city" as const, place: "" } : t)),
      tripId,
      city,
      media: item.post.capture?.media || [],
    });
    if (!r.ok) return setMessage(r.message);
    if (keptPlaces.length) {
      const p = inbox.toTrip(item.id, keptPlaces.map((c) => c.id), tripId);
      if (!p.ok) return setMessage(p.message);
    }
    // A place saved earlier gets the new advice added to its memo; its own words stay.
    for (const place of alreadySaved) {
      const add = keptTips
        .filter((t) => t.kind === "place" && !kept.has(placeKey(t.place)) && placeKey(place.name).includes(placeKey(t.place)))
        .map((t) => "꿀팁: " + t.text)
        .filter((l) => !(place.note || "").includes(l));
      if (add.length) setPlaceNote(tripId, place.id, [place.note, ...add].filter(Boolean).join("\n"));
    }
    if (!keptPlaces.length && !alreadySaved.length) markPostReviewed(tripId, postId, "saved");
    const done = [
      keptPlaces.length ? `장소 ${keptPlaces.length}` : "",
      r.products ? `살 것 ${r.products}` : "",
      r.tips ? `꿀팁 ${r.tips}` : "",
    ].filter(Boolean);
    const text = done.length ? `${done.join(" · ")} 저장했어요.` : "이미 저장돼 있어요.";
    setOff(new Set());
    setSortError("");
    if (reviewMode) return goNext(text);
    setMessage(text);
  }
  function applyFix(action: "toShopping" | "reject" | "toPlace") {
    if (!fix || !inbox || !item) return;
    const r =
      fix.kind === "product"
        ? inbox.addCandidate(item.id, fix.p.name)
        : action === "toShopping"
          ? inbox.shopCandidates(item.id, [fix.id], { where: city, tripId })
          : inbox.reject(item.id, [fix.id]);
    if (fix.kind === "product" && r.ok) setOff((o) => new Set([...o, fix.p.id + ":moved"]));
    setMessage(r.message);
    setFix(null);
  }
  const showLines = !sorted && !sorting && (lines || !item?.reading);
  const index = posts.findIndex((p) => p.id === postId);
  const bar = sorting ? (reviewMode ? "review" : "") : sorted && keptTotal ? "sorted" : sorted ? (reviewMode ? "review" : "") : picked.length ? "pick" : mergedPlaces.length ? "merged" : reviewMode ? "review" : "";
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
      <P>{showLines ? "장소를 골라 주소를 확인하세요." : "장소·살 것·꿀팁으로 나눠 저장해요."} 일정은 나중에 AI가 제안해요.</P>
      <CapturePanel
        tripId={tripId}
        post={post}
        onMessage={setMessage}
        split={!!inbox}
        little={!post.reviewed && (fresh ? (fresh.products.length + fresh.tips.length + item!.post.candidates.length) < 3 : !sorting && !readableTripPost(post))}
      />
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
      {sorting && (
        <View style={[card, { flexDirection: "row", alignItems: "center", gap: 12 }]}>
          <ActivityIndicator color={ui.ink} />
          <Text style={{ flex: 1, fontSize: 17, color: ui.ink }}>장소·살 것·꿀팁 나누는 중</Text>
        </View>
      )}
      {!sorting && !!sortError && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginBottom: 8 }}>{sortError}</Text>
      )}
      {sorted && foundPlaces.length > 0 && (
        <View style={card}>
          <SectionTitle icon="location-outline" title={`장소 ${foundPlaces.length}`} />
          {foundPlaces.map((c, i) => (
            <Row
              key={c.id}
              first={i === 0}
              on={!off.has(c.id)}
              onPress={() => flip(c.id)}
              onMore={() => setFix({ kind: "place", id: c.id, name: c.name })}
              title={c.name}
              sub={[
                c.confidence === "low" ? "장소가 맞는지 확인해 주세요" : "",
                ...foundTips.filter((t) => t.kind === "place" && placeKey(t.place) === placeKey(c.name)).map((t) => "꿀팁: " + t.text),
              ].filter(Boolean).join("\n")}
              badge={
                foundProducts.some((p) => p.place && placeKey(p.place) === placeKey(c.name))
                  ? `살 것 ${foundProducts.filter((p) => p.place && placeKey(p.place) === placeKey(c.name)).length}`
                  : ""
              }
            />
          ))}
        </View>
      )}
      {sorted && foundProducts.length > 0 && (
        <View style={card}>
          <SectionTitle icon="bag-handle-outline" title={`살 것 ${foundProducts.length}`} />
          {foundProducts.map((p, i) => (
            <Row
              key={p.id}
              first={i === 0}
              on={!off.has(p.id)}
              onPress={() => flip(p.id)}
              onMore={() => setFix({ kind: "product", p })}
              title={[p.brand, p.name].filter(Boolean).join(" ")}
              sub={p.note}
              right={p.place || p.where}
            />
          ))}
        </View>
      )}
      {sorted && foundTips.length > 0 && (
        <View style={card}>
          <SectionTitle icon="bulb-outline" title={`꿀팁 ${foundTips.length}`} />
          {foundTips.map((t, i) => (
            <Row key={t.id} first={i === 0} on={!off.has(t.id)} onPress={() => flip(t.id)} title={t.text} sub={tipWhere(t, city)} wrap />
          ))}
        </View>
      )}
      {sorted && !foundTotal && !sortError && <P>이 게시물에서 찾은 건 모두 정리했어요.</P>}
      {!sorting && (boughtHere.length > 0 || tipsHere.length > 0) && (
        <View style={card}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink, marginBottom: 4 }}>이 게시물에서 저장한 살 것·꿀팁</Text>
          {boughtHere.map((x) => (
            <View key={x.id} style={{ borderTopWidth: 1, borderTopColor: ui.subtle }}>
              <ShoppingRow
                item={x}
                onToggle={() => setMessage(inbox!.setBought(x.id, !x.boughtAt).message)}
                onPress={() => router.push({ pathname: "/inbox", params: { tab: "shopping" } })}
              />
            </View>
          ))}
          {tipsHere.map((t) => (
            <View key={t.id} style={{ flexDirection: "row", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: ui.subtle }}>
              <Ionicons name="bulb-outline" size={20} color={ui.ink} />
              <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: ui.ink }}>{t.text}</Text>
            </View>
          ))}
        </View>
      )}
      {!!inbox && !sorting && readableTripPost(post) && (
        <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
          {fresh && lines ? (
            <Action title="나눈 목록으로 돌아가기" tone="link" onPress={() => setLines(false)} />
          ) : (
            <Action
              title={item?.reading ? "다시 나누기" : "장소·살 것·꿀팁으로 나누기"}
              tone={item?.reading ? "link" : "secondary"}
              onPress={() => void sort()}
            />
          )}
          {!!item?.reading && !lines && !!availableCandidates.length && (
            <Action title="캡션 줄에서 직접 고르기" tone="link" onPress={() => setLines(true)} />
          )}
        </View>
      )}
      {showLines && !!availableCandidates.length && (
        <>
          <Text style={[s.title, { marginBottom: 6 }]}>무엇을 저장할까요?</Text>
          <P>
            {post.capture ? "화면 글자나 붙여 넣은 글" : "캡션"}에서 찾은 글이에요. 이름과 설명이 여러 줄로 나뉘어 있으면 함께 골라 합친 뒤,
            장소·살 것·꿀팁 중 어디에 저장할지 고르세요.
          </P>
        </>
      )}
      {showLines && availableCandidates.map((c) => {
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
      {!!(showLines ? availableCandidates.length : item?.reading || sorting) && !adding && (
        <Action title="+ 빠진 장소 직접 적기" tone="link" onPress={() => setAdding(true)} />
      )}
      {(adding || (showLines && !availableCandidates.length)) && (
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
            title={savedAny ? "이 게시물 완료 ✓" : showLines ? "장소 없음 · 이 게시물 완료 ✓" : "저장할 것 없음 · 이 게시물 완료 ✓"}
            secondary
            onPress={() => {
              markPostReviewed(tripId, postId, savedAny ? "saved" : "skipped");
              setMessage("완료한 게시물로 표시했어요. 남은 후보는 그대로 둬요.");
            }}
          />
        ))}
    </Page>
    <Sheet visible={mergeOpen && picked.length >= 2} title="어느 게 이름인가요?" onClose={() => setMergeOpen(false)}>
      <P>이름을 누르면 바로 합쳐져요. 나머지 글은 메모로 들어가요.</P>
      <View style={{ gap: 10 }}>
        {picked.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${c.name} 이름으로 합치기`}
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
    <Sheet visible={!!fix} title={fix?.kind === "place" ? fix.name : fix?.kind === "product" ? fix.p.name : ""} onClose={() => setFix(null)}>
      {fix?.kind === "place" ? (
        <>
          <SheetLine icon="bag-handle-outline" label="살 것으로 옮기기" onPress={() => applyFix("toShopping")} />
          <SheetLine icon="close-circle-outline" label="장소 아님 · 빼기" onPress={() => applyFix("reject")} />
        </>
      ) : (
        <SheetLine icon="location-outline" label="장소로 옮기기" onPress={() => applyFix("toPlace")} />
      )}
    </Sheet>
    {!!bar && (
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, borderTopWidth: 1, borderColor: ui.line, backgroundColor: ui.surface }}>
        {bar === "review" && !!message && <Text accessibilityRole="alert" style={barText}>{message}</Text>}
        {bar === "sorted" && (
          <BarHead
            text={
              message ||
              [
                keptPlaces.length ? `장소 ${keptPlaces.length}` : "",
                keptProducts.length ? `살 것 ${keptProducts.length}` : "",
                keptTips.length ? `꿀팁 ${keptTips.length}` : "",
              ].filter(Boolean).join(" · ")
            }
            action="모두 해제"
            onPress={() => {
              setMessage("");
              setOff((o) => new Set([...o, ...[...foundPlaces, ...foundProducts, ...foundTips].map((x) => x.id)]));
            }}
          />
        )}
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
            text={message || `합친 것 ${mergedPlaces.length}개가 있어요. 종류가 섞였으면 골라서 따로 저장하세요.`}
            action={canUndo ? "되돌리기" : ""}
            onPress={takeBack}
          />
        )}
        {!!inbox && (bar === "pick" || bar === "merged") && (
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
            {([["place", "장소"], ["product", "살 것"], ["tip", "꿀팁"]] as const).map(([id, label]) => (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityLabel={`${label}(으)로 저장`}
                accessibilityState={{ checked: saveAs === id }}
                onPress={() => setSaveAs(id)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 10,
                  borderWidth: saveAs === id ? 1.5 : 1,
                  borderColor: saveAs === id ? ui.ink : ui.line,
                  backgroundColor: saveAs === id ? ui.lemon : ui.surface,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: saveAs === id ? "700" : "400", color: ui.ink }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {bar === "review" && (
            <BarButton
              title={savedAny ? "완료 · 다음 게시물" : showLines ? "장소 없음 · 넘기기" : "저장 안 하고 넘기기"}
              onPress={() => {
                markPostReviewed(tripId, postId, savedAny ? "saved" : "skipped");
                goNext();
              }}
            />
          )}
          {bar === "sorted" && reviewMode && (
            <BarButton
              title="넘기기"
              onPress={() => {
                markPostReviewed(tripId, postId, savedAny ? "saved" : "skipped");
                goNext();
              }}
            />
          )}
          {bar === "sorted" && (
            <BarButton title={reviewMode ? `${keptTotal}개 저장 · 다음 ›` : `${keptTotal}개 저장`} tone="dark" onPress={saveSorted} />
          )}
          {bar === "pick" && picked.length >= 2 && (
            <BarButton title="하나로 합치기" tone="lemon" onPress={() => setMergeOpen(true)} />
          )}
          {(bar === "pick" || bar === "merged") && saveAs !== "place" && (
            <BarButton
              title={saveAs === "product" ? `살 것 ${lineRows.length}개 저장` : `꿀팁 ${lineRows.length}개 저장`}
              tone="dark"
              onPress={() => saveLineRows(saveAs)}
            />
          )}
          {bar === "pick" && saveAs === "place" && (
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
          {bar === "merged" && saveAs === "place" && (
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

const card = { backgroundColor: ui.surface, borderRadius: 16, borderWidth: 1, borderColor: ui.line, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 12 } as const;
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
