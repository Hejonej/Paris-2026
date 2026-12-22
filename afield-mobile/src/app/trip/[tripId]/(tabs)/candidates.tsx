import { LeftOutList } from "../../../../leftOutUI";
import { LEFT_TEXT, openLeftOut } from "../../../../leftOut";
import { SwipeRow } from "../../../../swipeRow";
import * as Clipboard from "expo-clipboard";
import { useInbox } from "../../../../inboxStore";
import { takePendingUndo } from "../../../../candidateUndo";
import { findDuplicates } from "../../../../duplicates";
import { recommendedTimes } from "../../../../recommended";
import { listText } from "../../../../listExport";
import { PostStatus, postState } from "../../../../postStatus";
import type { RemovedCandidate } from "../../../../candidateEditing";
import { multiCity, placeCity } from "../../../../tripCity";
import { cityName, citiesOn, tripCities } from "../../../../segments";
import { localToday } from "../../../../planner";
import { CHAPTERS, chapterLabel, guessChapters, placeKey } from "../../../../placeBook";
import type { ChapterId } from "../../../../placeBook";
import { usePlaceBookOverrides } from "../../../../placeBookStore";
import { TaskRow } from "../../../../taskRow";
import { placeText } from "../../../../placeText";
import React, { useCallback, useEffect, useState } from "react";
import { useRouter, useFocusEffect } from "expo-router";
import { Text, Pressable, View, Image, FlatList, ScrollView, Share } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { inspirationProgress, nextPostToReview, reviewProgress } from "../../../../inspirationProgress";
import { H, P, Action, Label, Field, s } from "../../../../ui";
import { Sheet, StatusLine } from "../../../../sheet";
import { tripPlaces, dateLabel } from "../../../../data";
import { imageSource } from "../../../../images";
import { useTripParams } from "../../../../route";
import { useTrips } from "../../../../store";
import { ui } from "../../../../theme";
import { platformOf, platformLabel } from "../../../../capture";
export default function Candidates() {
  const { tripId, section, startPost, postFilter, returnTo, date } =
    useTripParams();
  const router = useRouter();
  const { trips, removeCandidate, restoreCandidate } = useTrips();
  // Last swipe-removed place, for 되돌리기 (or a message when it could not be removed).
  const [swiping, setSwiping] = useState(false);
  // 꾹 누르기: every place row wiggles and shows a "−" button to take it out.
  const [editing, setEditing] = useState(false);
  const [undo, setUndo] = useState<{ text: string; removed?: RemovedCandidate }>();
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(undefined), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  const trip = trips.find((t) => t.id === tripId);
  const list = tripPlaces(trip).filter((p) => trip?.candidates.includes(p.id));
  const { posts, pendingPosts, completedPostIds } = inspirationProgress(trip);
  const [filter, setFilter] = useState(
    postFilter === "all" ? "all" : "pending",
  );
  const [tab, setTab] = useState(
    section === "inspiration" ? "posts" : "places",
  );
  const [placeFilter, setPlaceFilter] = useState("all");
  const [linkNote, setLinkNote] = useState("");
  const inbox = useInbox();
  // Multi-city chapters: places by city ("" = city not known yet).
  const cityTabs = trip && multiCity(trip) ? tripCities(trip).map((c) => c.city) : [];
  // While travelling, the city the traveler is in today comes first (decided 12-19).
  const today = localToday();
  const todayCity =
    trip && cityTabs.length && trip.start <= today && today <= trip.end
      ? cityTabs.find((c) => c.toLowerCase() === citiesOn(trip, today).at(-1)?.city.toLowerCase()) || ""
      : "";
  const cityOf = (p: (typeof list)[number]) => (trip ? placeCity(trip, p as { area?: string; address?: string; note?: string; description?: string }) : "");
  // Today's city opens first only when something is saved there (none in Uluru yet → 전체).
  const todayHas = !!todayCity && list.some((p) => cityOf(p) === todayCity);
  const [cityFilter, setCityFilter] = useState(todayHas ? todayCity : "all");
  useEffect(() => {
    if (cityFilter && cityFilter !== "all" && cityFilter === todayCity && !todayHas) setCityFilter("all");
  }, [todayHas]);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [kind, setKind] = useState("all");
  const { overrides } = usePlaceBookOverrides();
  const kindsOf = (p: (typeof list)[number]) =>
    overrides.chapters[placeKey(placeText(p.name))] ||
    guessChapters({ name: placeText(p.name), category: p.category, note: "note" in p ? p.note : undefined, description: p.description });
  const kindChoices = CHAPTERS.filter((c) => list.some((p) => kindsOf(p).includes(c.id)));
  const filterCount = (kind !== "all" ? 1 : 0) + (placeFilter !== "all" ? 1 : 0);
  useFocusEffect(
    useCallback(() => {
      const pending = takePendingUndo();
      if (pending) setUndo(pending);
    }, []),
  );
  useFocusEffect(
    useCallback(() => {
      if (section === "inspiration") {
        setTab("posts");
        setFilter(postFilter === "all" ? "all" : "pending");
      } else if (section === "places") setTab("places");
    }, [section, postFilter]),
  );
  const scheduled = (id: string) =>
    trip?.days.filter((d) =>
      d.items.some((e) => (e.placeId || e.location?.placeId) === id),
    ) || [];
  const confirmed = (p: (typeof list)[number]) =>
    !("matchStatus" in p) || p.matchStatus === "confirmed";
  const ready = list.filter(confirmed).filter((p) => !scheduled(p.id).length);
  // Why the last applied AI plan left places out; gone from here once a place is scheduled.
  const leftOut = openLeftOut(trip).filter((i) => {
    const p = list.find((x) => x.id === i.id);
    return !!p && confirmed(p) && (cityFilter === "all" || cityOf(p) === cityFilter);
  });
  const leftWhy = new Map(leftOut.map((i) => [i.id, i]));
  const [whyOpen, setWhyOpen] = useState(false);
  const needsAddress = list.filter((p) => !confirmed(p)).length;
  const openPost = (postId: string) =>
    router.push({
      pathname: "/trip/[tripId]/inspiration/[postId]",
      params: { tripId, postId, returnTo, date },
    });
  type Row =
    | { kind: "place"; id: string; place: (typeof list)[number] }
    | { kind: "post"; id: string; post: (typeof posts)[number] };
  const q = query.trim().toLocaleLowerCase();
  const rows: Row[] =
    tab === "posts"
      ? (filter === "pending" ? reviewProgress(trip).left : filter === "done" ? posts.filter((p) => postState(trip, p.id) !== "new") : posts)
          .filter((p) =>
            `${placeText(p.name)} ${p.collection} ${p.caption}`
              .toLocaleLowerCase()
              .includes(q),
          )
          .map((post) => ({ kind: "post", id: post.id, post }))
      : list
          .filter(
            (p) =>
              `${placeText(p.name)} ${p.query} ${"note" in p ? p.note || "" : ""} ${"address" in p ? p.address || "" : ""}`
                .toLocaleLowerCase()
                .includes(q) &&
              (cityFilter === "all" || cityOf(p) === cityFilter) &&
              (kind === "all" || kindsOf(p).includes(kind as ChapterId)) &&
              (placeFilter === "all" ||
                (placeFilter === "verify"
                  ? !confirmed(p)
                  : placeFilter === "scheduled"
                    ? scheduled(p.id).length > 0
                    : confirmed(p) && !scheduled(p.id).length)),
          )
          .map((place) => ({ kind: "place", id: place.id, place }));
  // The places on screen (this city, search and filters) as text to paste elsewhere.
  const shownPlaces = rows.flatMap((r) => (r.kind === "place" ? [r.place] : []));
  function exportText() {
    const where = cityFilter === "all" ? trip?.name || "" : cityFilter ? cityName(cityFilter) : "도시 미정";
    return listText(
      `가고 싶은 곳 · ${where} ${shownPlaces.length}곳`,
      shownPlaces.map((p) => ({
        name: placeText(p.name),
        kind: kindsOf(p).filter((k) => k !== "etc").map(chapterLabel)[0] || "분류 전",
        city: cityFilter === "all" && cityTabs.length ? (cityOf(p) ? cityName(cityOf(p)) : "도시 미정") : "",
        address: "address" in p ? p.address : undefined,
        unconfirmed: !confirmed(p),
        must: trip?.planning?.mustIds?.includes(p.id),
        times: recommendedTimes(trip, p.id),
        dates: scheduled(p.id).map((d) => dateLabel(d.date)),
        note: "note" in p ? p.note : undefined,
      })),
    );
  }
  async function copyList() {
    try {
      await Clipboard.setStringAsync(exportText());
      setUndo({ text: `${shownPlaces.length}곳을 복사했어요. 채팅이나 메모에 붙여 넣으세요.` });
    } catch {
      setUndo({ text: "복사하지 못했어요. ‘공유’를 눌러 보세요." });
    }
  }
  async function shareList() {
    try {
      await Share.share({ message: exportText() });
    } catch {
      setUndo({ text: "공유 창을 열지 못했어요. ‘복사’를 눌러 보세요." });
    }
  }
  // "안 본 게시물": posts with nothing saved and not marked "장소 없음" (see reviewProgress).
  const unseen = reviewProgress(trip);
  const nextUnseen =
    unseen.left.find((p) => p.id === startPost) || nextPostToReview(trip);
  // A copied Instagram link: saved like a share, then reviewed with this trip already chosen.
  async function pasteLink() {
    setLinkNote("");
    const raw = await Clipboard.getStringAsync().catch(() => "");
    if (!raw.trim()) return setLinkNote("복사한 링크가 없어요. 인스타에서 ‘링크 복사’를 누른 뒤 다시 눌러 주세요.");
    const r = await inbox.receive({ text: raw, via: "clipboard" });
    if (!r.ok || !r.itemId) return setLinkNote(r.message);
    router.push({ pathname: "/inbox/[itemId]", params: { itemId: r.itemId, tripId } });
  }
  const importRow = (icon: React.ComponentProps<typeof Ionicons>["name"], title: string, pathname: "/trip/[tripId]/capture" | "/trip/[tripId]/instagram" | "paste") => (
    <Pressable
      key={pathname}
      accessibilityRole="button"
      onPress={() => (pathname === "paste" ? void pasteLink() : router.push({ pathname, params: { tripId, returnTo, date } }))}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14, borderRadius: 14, backgroundColor: ui.surface, marginBottom: 8 }}
    >
      <Ionicons name={icon} size={22} color={ui.ink} />
      <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: ui.ink }}>{title}</Text>
      <Ionicons name="chevron-forward" size={18} color={ui.muted} />
    </Pressable>
  );
  const importMore = (
    <>
      <Text style={{ fontSize: 16, fontWeight: "800", color: ui.ink, marginBottom: 8 }}>더 가져오기</Text>
      {importRow("link", "복사한 인스타 링크 붙여넣기", "paste")}
      {!!linkNote && <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger, marginBottom: 8 }}>{linkNote}</Text>}
      {importRow("images-outline", "스크린샷 · 화면 녹화에서 찾기", "/trip/[tripId]/capture")}
      {importRow("document-text-outline", posts.length ? "다른 Instagram JSON 가져오기" : "Instagram JSON 가져오기", "/trip/[tripId]/instagram")}
    </>
  );
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
    <FlatList
      scrollEnabled={!swiping}
      style={{ backgroundColor: ui.bg, flex: 1 }}
      contentContainerStyle={{ padding: 20, paddingBottom: 80 }}
      data={rows}
      keyExtractor={(r) => r.kind + r.id}
      ListHeaderComponent={
        tab === "posts" ? (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="가고 싶은 곳으로 돌아가기"
            onPress={() => {
              setTab("places");
              setQuery("");
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, alignSelf: "flex-start" }}
          >
            <Ionicons name="chevron-back" size={18} color={ui.blue} />
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>가고 싶은 곳</Text>
          </Pressable>
          <H>{startPost ? "게시물을 가져왔어요" : `가져온 게시물 ${posts.length}`}</H>
          <Field
            accessibilityLabel="게시물 검색"
            placeholder="게시물·컬렉션 검색"
            value={query}
            onChangeText={setQuery}
            clearButtonMode="while-editing"
          />
          {nextUnseen && !q && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`안 본 게시물 ${unseen.left.length}개 이어서 보기`}
              onPress={() =>
                router.push({
                  pathname: "/trip/[tripId]/inspiration/[postId]",
                  params: { tripId, postId: nextUnseen.id, review: "1", returnTo, date },
                })
              }
              style={{ borderLeftWidth: 2, borderColor: ui.ink, paddingLeft: 14, paddingVertical: 4, marginBottom: 16 }}
            >
              <Label>안 본 게시물 {unseen.left.length}개 · {unseen.seen}/{unseen.total} 봤어요</Label>
              <Text style={s.title} numberOfLines={2}>
                {nextUnseen.name}
              </Text>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue, marginTop: 6 }}>이어서 보기 →</Text>
            </Pressable>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            {[
              { id: "pending", label: `안 본 게시물 ${unseen.left.length}` },
              { id: "done", label: `본 게시물 ${unseen.seen}` },
              { id: "all", label: `전체 ${posts.length}` },
            ].map((f) => (
              <Pressable
                key={f.id}
                accessibilityRole="button"
                accessibilityState={{ selected: filter === f.id }}
                onPress={() => setFilter(f.id)}
                style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center", backgroundColor: filter === f.id ? ui.subtle : "transparent", borderRadius: 6 }}
              >
                <Text style={{ fontSize: 16, color: ui.ink }}>{f.label}</Text>
              </Pressable>
            ))}
          </View>
          {!trip ? (
            <P>여행 정보를 불러올 수 없어요.</P>
          ) : (
            !rows.length && (
              <P>
                {q
                  ? "조건에 맞는 게시물이 없어요."
                  : posts.length
                    ? "모든 게시물의 장소를 일정에 연결했어요. 전체 목록에서 다시 볼 수 있어요."
                    : "가져온 게시물이 없어요. Instagram JSON이나 스크린샷·화면 녹화를 올려 주세요."}
              </P>
            )
          )}
        </View>
        ) : (
        <View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 8 }}>
            <Text style={{ flex: 1, fontSize: 28, lineHeight: 36, fontWeight: "700", color: ui.ink }}>가고 싶은 곳</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="장소 직접 추가"
              onPress={() => router.push({ pathname: "/trip/[tripId]/recommend", params: { tripId, tab: "manual" } })}
              style={{ height: 36, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderRadius: 18, backgroundColor: ui.ink, marginRight: 4 }}
            >
              <Ionicons name="add" size={18} color="#fff" />
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>추가</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="장소 검색"
              accessibilityState={{ expanded: searching }}
              onPress={() => {
                if (searching) setQuery("");
                setSearching(!searching);
              }}
              style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name={searching ? "close" : "search"} size={22} color={ui.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={filterCount ? `필터 ${filterCount}개 적용됨` : "필터"}
              accessibilityState={{ expanded: filtering }}
              onPress={() => setFiltering(!filtering)}
              style={{ minWidth: 44, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}
            >
              <Ionicons name="options-outline" size={22} color={ui.ink} />
              {filterCount > 0 && (
                <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: ui.blue, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }}>
                  <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700" }}>{filterCount}</Text>
                </View>
              )}
            </Pressable>
          </View>
          {cityTabs.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 16 }}>
              {[
                { id: "all", label: `전체 ${list.length}` },
                ...cityTabs
                  .map((c) => ({ id: c, n: list.filter((p) => cityOf(p) === c).length }))
                  .filter((c) => c.n > 0 || c.id === cityFilter)
                  .map((c) => ({ id: c.id, label: `${cityName(c.id)} ${c.n}` })),
                ...(list.some((p) => !cityOf(p)) ? [{ id: "", label: `도시 미정 ${list.filter((p) => !cityOf(p)).length}` }] : []),
              ].map((c) => (
                <Pressable
                  key={c.id || "none"}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: cityFilter === c.id }}
                  onPress={() => setCityFilter(c.id)}
                  style={{ minHeight: 40, justifyContent: "center", borderBottomWidth: 2, borderColor: cityFilter === c.id ? ui.ink : "transparent" }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600", color: cityFilter === c.id ? ui.ink : ui.muted }}>{c.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {searching && (
            <Field
              accessibilityLabel="저장 장소 검색"
              placeholder="장소·주소·메모 검색"
              value={query}
              onChangeText={setQuery}
              autoFocus
              clearButtonMode="while-editing"
            />
          )}
          {filtering && (
            <View style={{ paddingVertical: 8, marginBottom: 8, borderBottomWidth: 1, borderColor: ui.line }}>
              <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 6 }}>종류</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                {[{ id: "all", label: "전체" }, ...kindChoices].map((k) => (
                  <Pressable
                    key={k.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: kind === k.id }}
                    onPress={() => setKind(k.id)}
                    style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderRadius: 20, borderWidth: 1, borderColor: kind === k.id ? ui.ink : ui.line, backgroundColor: kind === k.id ? ui.ink : "transparent" }}
                  >
                    <Text style={{ fontSize: 16, color: kind === k.id ? "#fff" : ui.ink }}>{k.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 6 }}>상태</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {[
                  { id: "all", label: "전체" },
                  { id: "verify", label: "주소 확인 필요" },
                  { id: "ready", label: "일정에 없음" },
                  { id: "scheduled", label: "일정에 있음" },
                ].map((f) => (
                  <Pressable
                    key={f.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: placeFilter === f.id }}
                    onPress={() => setPlaceFilter(f.id)}
                    style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderRadius: 20, borderWidth: 1, borderColor: placeFilter === f.id ? ui.ink : ui.line, backgroundColor: placeFilter === f.id ? ui.ink : "transparent" }}
                  >
                    <Text style={{ fontSize: 16, color: placeFilter === f.id ? "#fff" : ui.ink }}>{f.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="저장한 곳 책처럼 보기"
                onPress={() => router.push({ pathname: "/places", params: { trip: tripId } })}
                style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginTop: 8 }}
              >
                <Ionicons name="book-outline" size={16} color={ui.blue} />
                <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>종류별로 책처럼 보기 ›</Text>
              </Pressable>
            </View>
          )}
          {!q && !filterCount && (
            <View style={{ marginBottom: 4 }}>
              {nextUnseen && (
                <TaskRow
                  icon="albums-outline"
                  text={`안 본 게시물 ${unseen.left.length}`}
                  action="이어서 보기"
                  label={`안 본 게시물 ${unseen.left.length}개 이어서 보기`}
                  onPress={() =>
                    router.push({
                      pathname: "/trip/[tripId]/inspiration/[postId]",
                      params: { tripId, postId: nextUnseen.id, review: "1", returnTo, date },
                    })
                  }
                  onMore={() => {
                    setTab("posts");
                    setQuery("");
                  }}
                />
              )}
              {!nextUnseen && posts.length > 0 && (
                <TaskRow
                  icon="albums-outline"
                  text={`가져온 게시물 ${posts.length}`}
                  action="보기"
                  onPress={() => {
                    setTab("posts");
                    setFilter("all");
                    setQuery("");
                  }}
                />
              )}
              {needsAddress > 0 && (
                <TaskRow
                  icon="location-outline"
                  text={`주소 확인 필요 ${needsAddress}`}
                  action="골라 보기"
                  onPress={() => setPlaceFilter("verify")}
                />
              )}
              {findDuplicates(trip).length > 0 && (
                <TaskRow
                  icon="copy-outline"
                  text={`겹치는 장소 ${findDuplicates(trip).length}쌍`}
                  action="정리하기"
                  onPress={() => router.push({ pathname: "/trip/[tripId]/duplicates", params: { tripId } })}
                />
              )}
              {leftOut.length > 0 && (
                <TaskRow
                  icon="help-circle-outline"
                  text={`AI 일정에서 빠진 곳 ${leftOut.length}`}
                  action="이유 보기"
                  onPress={() => setWhyOpen(true)}
                />
              )}
              {ready.length > 0 && (
                <TaskRow
                  icon="sparkles-outline"
                  text={`일정에 없는 곳 ${ready.length}`}
                  action="AI로 계획하기"
                  label={`일정에 없는 곳 ${ready.length}곳으로 AI 계획하기`}
                  onPress={() => router.push({ pathname: "/trip/[tripId]/plan", params: { tripId } })}
                />
              )}
            </View>
          )}
          {shownPlaces.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
              <Text style={{ flex: 1, fontSize: 16, color: ui.muted }}>{`목록 ${shownPlaces.length}곳`}</Text>
              {(
                [
                  ["복사", "copy-outline", copyList],
                  ["공유", "share-outline", shareList],
                ] as const
              ).map(([label, icon, run]) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={`보이는 ${shownPlaces.length}곳 목록 ${label}`}
                  onPress={() => void run()}
                  style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8 }}
                >
                  <Ionicons name={icon} size={18} color={ui.ink} />
                  <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>{label}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {!trip ? (
            <P>여행 정보를 불러올 수 없어요.</P>
          ) : (
            !rows.length && (
              <View style={{ alignItems: "center", paddingVertical: 36, gap: 10 }}>
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: ui.lemon, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="bookmark-outline" size={28} color={ui.ink} />
                </View>
                <Text style={{ fontSize: 18, fontWeight: "800", color: ui.ink, textAlign: "center" }}>
                  {q || filterCount
                    ? "조건에 맞는 곳이 없어요"
                    : cityFilter !== "all"
                      ? `${cityFilter ? cityName(cityFilter) : "도시 미정"}에 저장한 곳이 아직 없어요`
                      : "아직 저장한 곳이 없어요"}
                </Text>
                {q || filterCount ? (
                  <Text style={{ fontSize: 16, color: ui.muted }}>검색어나 필터를 바꿔 보세요</Text>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: "/trip/[tripId]/recommend", params: { tripId, tab: "manual" } })}
                    style={{ height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: ui.ink, flexDirection: "row", alignItems: "center", gap: 6 }}
                  >
                    <Ionicons name="add" size={20} color={ui.lemon} />
                    <Text style={{ fontSize: 16, fontWeight: "800", color: ui.lemon }}>장소 추가</Text>
                  </Pressable>
                )}
              </View>
            )
          )}
        </View>
        )
      }
      ListFooterComponent={
        <View style={{ marginTop: 20 }}>
          {importMore}
        </View>
      }
      renderItem={({ item: r }) =>
        r.kind === "post" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${r.post.name} 게시물에서 장소 고르기`}
            onPress={() => openPost(r.post.id)}
            style={{
              paddingVertical: 18,
              borderBottomWidth: 1,
              borderColor: ui.line,
              opacity: postState(trip, r.post.id) === "done" ? 0.55 : 1,
            }}
          >
            <PostStatus status={postState(trip, r.post.id)} />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginBottom: 8,
              }}
            >
              <Ionicons
                name={
                  r.post.capture
                    ? "images-outline"
                    : platformOf(r.post) === "instagram"
                      ? "logo-instagram"
                      : "link-outline"
                }
                size={16}
                color={ui.muted}
              />
              <Text style={{ fontSize: 16, color: ui.muted }}>
                {r.post.capture ? "" : platformLabel(platformOf(r.post)) + " · "}
                {r.post.collection}
              </Text>
            </View>
            <Text
              style={{
                fontSize: 17,
                lineHeight: 25,
                fontWeight: "600",
                color: ui.ink,
              }}
              numberOfLines={2}
            >
              {r.post.name}
            </Text>
            <Text
              style={{
                fontSize: 16,
                lineHeight: 22,
                color: ui.muted,
                marginTop: 6,
              }}
            >
              추출된 이름 {r.post.candidates.length}개 · 저장한 장소{" "}
              {trip?.importedPlaces?.filter((p) =>
                p.sourcePostIds.includes(r.post.id),
              ).length || 0}
              곳
            </Text>
            <StatusLine
              label={
                completedPostIds.has(r.post.id)
                  ? "일정에 연결됨 · 장소 더 고르기 가능"
                  : "장소 선택 가능 · 게시물 자체는 일정에 들어가지 않아요"
              }
              verified={completedPostIds.has(r.post.id)}
            />
          </Pressable>
        ) : (
          <SwipeRow
            onSwiping={setSwiping}
            editing={editing}
            accessibilityLabel={placeText(r.place.name)}
            label={scheduled(r.place.id).length ? "일정에 있음" : "빼기"}
            onRemove={() => {
              const result = removeCandidate(tripId, r.place.id);
              if (!result.ok || !result.removed) return setUndo({ text: result.message });
              setUndo({ text: `‘${placeText(r.place.name)}’을 뺐어요`, removed: result.removed });
            }}
          >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${placeText(r.place.name)} 저장 장소 열기`}
            accessibilityHint="꾹 누르면 여러 장소를 한 번에 뺄 수 있어요"
            onLongPress={() => setEditing(true)}
            delayLongPress={450}
            onPress={() =>
              editing ? setEditing(false) : router.push({
                pathname: "/trip/[tripId]/place/[placeId]",
                params: { tripId, placeId: r.place.id, returnTo, date },
              })
            }
            style={{
              flexDirection: "row",
              gap: 14,
              paddingVertical: 14,
              alignItems: "center",
              borderBottomWidth: 1,
              borderColor: ui.line,
            }}
          >
            {r.place.image ? (
              <Image
                source={imageSource(r.place.image)}
                style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: ui.line }}
              />
            ) : (
              <View
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: !confirmed(r.place) ? "#FFF4E5" : scheduled(r.place.id).length ? ui.blueSoft : ui.subtle,
                }}
              >
                <Ionicons
                  name={KIND_ICON[kindsOf(r.place).find((k) => k !== "etc") || "etc"] || "location-outline"}
                  size={24}
                  color={!confirmed(r.place) ? "#B54708" : scheduled(r.place.id).length ? ui.blue : ui.ink}
                />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontSize: 17,
                  lineHeight: 24,
                  fontWeight: "600",
                  color: ui.ink,
                }}
                numberOfLines={2}
              >
                {placeText(r.place.name)}
              </Text>
              {"note" in r.place && !!r.place.note && (
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginTop: 2 }}
                >
                  {r.place.note}
                </Text>
              )}
              <View style={{ flexDirection: "row", marginTop: 4 }}>
              {!!recommendedTimes(trip, r.place.id) && (
                <Text
                  accessibilityLabel={`저장한 게시물 ${recommendedTimes(trip, r.place.id)}개가 추천`}
                  style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: ui.ink }}
                >
                  {`추천 ${recommendedTimes(trip, r.place.id)}번 · `}
                </Text>
              )}
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 22, color: ui.muted }}>
                {[
                  kindsOf(r.place).filter((k) => k !== "etc").map(chapterLabel)[0] || r.place.category,
                  cityFilter === "all" && cityOf(r.place) ? cityName(cityOf(r.place)) : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {" · "}
              </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    fontSize: 16,
                    lineHeight: 22,
                    color: !confirmed(r.place) ? "#B54708" : scheduled(r.place.id).length ? ui.lemonInk : ui.muted,
                    fontWeight: !confirmed(r.place) || scheduled(r.place.id).length ? "600" : "400",
                  }}
                >
                  {!confirmed(r.place)
                    ? "주소 확인 필요"
                    : scheduled(r.place.id).length
                      ? `일정에 있음 · ${scheduled(r.place.id).map((d) => dateLabel(d.date)).join(", ")}`
                      : leftWhy.has(r.place.id)
                        ? `일정에 없음 · ${LEFT_TEXT[leftWhy.get(r.place.id)!.code].short}`
                        : "일정에 없음"}
                </Text>
              </View>
            </View>
            <Text
              style={{ alignSelf: "center", color: ui.muted, fontSize: 22 }}
            >
              ›
            </Text>
          </Pressable>
          </SwipeRow>
        )
      }
    />
    {!!trip?.leftOut && (
      <Sheet visible={whyOpen} title="AI 일정에서 빠진 곳" onClose={() => setWhyOpen(false)}>
        <LeftOutList
          trip={trip}
          items={leftOut}
          title={`${dateLabel(trip.leftOut.start)} – ${dateLabel(trip.leftOut.end)} 일정`}
          onTighter={() => {
            setWhyOpen(false);
            router.push({ pathname: "/trip/[tripId]/plan", params: { tripId, tighter: "1" } });
          }}
        />
      </Sheet>
    )}
    {editing && !undo && (
      <View
        accessibilityLiveRegion="polite"
        style={{ position: "absolute", left: 16, right: 16, bottom: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: ui.ink, borderRadius: 10, paddingHorizontal: 16, minHeight: 48 }}
      >
        <Text style={{ flex: 1, color: "#fff", fontSize: 16 }}>빼려는 장소의 − 를 누르세요</Text>
        <Pressable accessibilityRole="button" onPress={() => setEditing(false)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>완료</Text>
        </Pressable>
      </View>
    )}
    {!!undo && (
      <View
        accessibilityLiveRegion="polite"
        style={{ position: "absolute", left: 16, right: 16, bottom: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: ui.ink, borderRadius: 10, paddingHorizontal: 16, minHeight: 48 }}
      >
        <Text style={{ flex: 1, color: "#fff", fontSize: 16 }} numberOfLines={2}>
          {undo.text}
        </Text>
        {!!undo.removed && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (undo.removed) restoreCandidate(undo.removed);
              setUndo(undefined);
            }}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: "#9DB8FF", fontSize: 16, fontWeight: "700" }}>되돌리기</Text>
          </Pressable>
        )}
      </View>
    )}
    </View>
  );
}

// 종류 → icon for a place row without a photo.
const KIND_ICON: Partial<Record<ChapterId, React.ComponentProps<typeof Ionicons>["name"]>> = {
  meal: "restaurant-outline",
  bakery: "ice-cream-outline",
  cafe: "cafe-outline",
  bar: "beer-outline",
  shopping: "bag-handle-outline",
  sights: "camera-outline",
  culture: "color-palette-outline",
  stay: "bed-outline",
  etc: "location-outline",
};
