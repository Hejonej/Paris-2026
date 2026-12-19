import React from "react";
import { whenLabel } from "../../../../timeOfDay";
import { cityLabel, cityName, citiesOn } from "../../../../segments";
import { TaskRow } from "../../../../taskRow";
import { TripOverview } from "../../../../overviewUI";
import { nextPostToReview, reviewProgress } from "../../../../inspirationProgress";
import { useRouter } from "expo-router";
import { Text, Pressable, View, Image, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Page, H, P, Action } from "../../../../ui";
import { cover, tripDates, tripState, dateLabel } from "../../../../data";
import { imageSource } from "../../../../images";
import { useTrips } from "../../../../store";
import { ui } from "../../../../theme";
import { useTripParams } from "../../../../route";
import { useInbox } from "../../../../inboxStore";
import { shoppingCounts } from "../../../../shopping";
export default function Home() {
  const { tripId } = useTripParams();
  const router = useRouter();
  const { trips } = useTrips();
  const inbox = useInbox();
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return <Page><H>여행을 찾을 수 없어요</H><Action title="여행 목록" onPress={() => router.replace("/chapters")} /></Page>;
  const state = tripState(trip);
  const past = state === "다녀온 여행";
  const count = trip.days.reduce((n, d) => n + d.items.length, 0);
  const today = new Date();
  const localDate = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  const next = trip.days.find((d) => d.date === localDate) || trip.days.find((d) => d.date > localDate && d.items.length) || trip.days.find((d) => d.date > localDate) || trip.days[0];
  const go = (screen: "itinerary" | "candidates" | "journal") => router.navigate({ pathname: `/trip/[tripId]/${screen}`, params: { tripId, ...(screen === "itinerary" && next ? { date: next.date } : {}) } });
  const plan = () => router.push({ pathname: "/trip/[tripId]/plan", params: { tripId } });
  const edit = () => router.push({ pathname: "/trip/[tripId]/edit", params: { tripId } });
  const needsPlan = !count && trip.candidates.length > 0;
  const review = reviewProgress(trip);
  const nextPost = nextPostToReview(trip);
  const resumePosts = !past && !trip.planDraft && !!nextPost;
  const shop = shoppingCounts(inbox.state, trip.id);
  const openShopping = () => router.push({ pathname: "/inbox", params: { tab: "shopping", trip: trip.id } });
  const openNextPost = () => nextPost && router.push({ pathname: "/trip/[tripId]/inspiration/[postId]", params: { tripId, postId: nextPost.id, review: "1" } });
  const travelling = state === "여행 중";
  const dayNo = travelling ? Math.round((Date.parse(localDate) - Date.parse(trip.start)) / 86400000) + 1 : 0;
  const hereCity = travelling ? citiesOn(trip, localDate).at(-1)?.city : "";
  const status = [state, dayNo ? `${dayNo}일째` : "", hereCity ? cityName(hereCity) : cityLabel(trip)].filter(Boolean).join(" · ");
  const needsAddress = (trip.importedPlaces || []).filter((p) => trip.candidates.includes(p.id) && p.matchStatus !== "confirmed").length;
  const isToday = next?.date === localDate;
  return <Page>
    <View style={styles.identity}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.kicker}>{status}</Text>
        <H>{trip.name}</H>
        <Text style={styles.meta}>{tripDates(trip)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="여행 정보 수정 · 대표 사진 변경" onPress={edit}>
        <Image source={imageSource(trip.coverUri || cover(trip.city))} style={styles.cover} />
        <View style={styles.editBadge}><Ionicons name="pencil" size={12} color="#fff" /></View>
      </Pressable>
    </View>
    {!!next && !past && <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>{isToday ? `오늘 · ${dateLabel(next.date)}` : dateLabel(next.date)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="일정 탭 열기" onPress={() => go("itinerary")} style={styles.edit}><Text style={styles.textLink}>일정 ›</Text></Pressable>
      </View>
      {!next.items.length && <P>아직 일정이 없어요.</P>}
      {next.items.slice(0, 3).map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${whenLabel(trip, next.date, item)} ${item.name} 일정 열기`} onPress={() => go("itinerary")} style={styles.scheduleRow}><Text style={styles.time}>{whenLabel(trip, next.date, item)}</Text><View style={styles.dot} /><Text style={styles.itemName} numberOfLines={1}>{item.name}</Text></Pressable>)}
      {next.items.length > 3 && <Text style={[styles.meta, { marginTop: 8 }]}>{`외 ${next.items.length - 3}곳`}</Text>}
    </View>}
    {(() => {
      const rows: React.ReactNode[] = [];
      if (past) rows.push(<TaskRow key="journal" icon="book-outline" text="여행을 기록으로 남기기" action="기록" onPress={() => go("journal")} />);
      if (!past && trip.planDraft) rows.push(<TaskRow key="draft" icon="sparkles-outline" text="만들어진 AI 제안" action="검토하기" onPress={plan} />);
      if (resumePosts && nextPost) rows.push(<TaskRow key="posts" icon="albums-outline" text={`안 본 게시물 ${review.left.length}`} action="이어서 보기" label={`안 본 게시물 ${review.left.length}개 이어서 보기`} onPress={openNextPost} />);
      if (!past && needsAddress) rows.push(<TaskRow key="addr" icon="location-outline" text={`주소 확인 필요 ${needsAddress}`} action="확인하기" onPress={() => go("candidates")} />);
      if (!past && needsPlan && !trip.planDraft) rows.push(<TaskRow key="plan" icon="sparkles-outline" text={`모은 장소 ${trip.candidates.length}곳으로 일정 만들기`} action="AI 계획" onPress={plan} />);
      if (!trip.candidates.length) rows.push(<TaskRow key="ig" icon="logo-instagram" text="가고 싶은 장소 모으기" action="가져오기" onPress={() => router.push({ pathname: "/trip/[tripId]/instagram", params: { tripId } })} />);
      return rows.length ? <View style={styles.section}><Text style={styles.sectionTitle}>할 일</Text>{rows}</View> : null;
    })()}
    {!past && <TripOverview trip={trip} today={travelling ? localDate : undefined} />}
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>더보기</Text>
      {!past && <TaskRow icon="options-outline" text="여행 조건 · AI 계획" action="" detail="숙소·항공·식사" label="여행 조건 입력하고 AI로 계획" onPress={plan} />}
      {trip.candidates.length > 0 && <TaskRow icon="bookmarks-outline" text="저장한 곳 모아보기" action="" detail={`${trip.candidates.length}곳`} label={`저장한 곳 종류별로 보기, ${trip.candidates.length}곳`} onPress={() => router.push({ pathname: "/places", params: { trip: trip.id } })} />}
      <TaskRow icon="bag-handle-outline" text="쇼핑 리스트" action="" detail={shop.total ? `살 것 ${shop.left} · 산 것 ${shop.bought}` : "추가하기"} label={`쇼핑 리스트 열기, 살 것 ${shop.left}개, 구매완료 ${shop.bought}개`} onPress={openShopping} />
    </View>
  </Page>;
}
const styles = StyleSheet.create({
  identity: { flexDirection: "row", gap: 20, paddingBottom: 20, alignItems: "flex-start" },
  kicker: { color: ui.muted, fontSize: 13, fontWeight: "600", marginBottom: 10 },
  meta: { color: ui.muted, fontSize: 14, lineHeight: 21 },
  cover: { width: 72, height: 88, borderRadius: 8, resizeMode: "cover", backgroundColor: ui.line },
  editBadge: { position: "absolute", right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: ui.bg },
  sectionTitle: { fontSize: 17, lineHeight: 24, fontWeight: "700", color: ui.ink, marginBottom: 4 },
  edit: { minHeight: 44, justifyContent: "center" }, textLink: { color: ui.blue, fontSize: 14, fontWeight: "600" },
  stats: { flexDirection: "row", alignItems: "center", paddingVertical: 16, borderTopWidth: 1, borderBottomWidth: 1, borderColor: ui.line },
  stat: { flex: 1, minHeight: 44, flexDirection: "row", gap: 10, alignItems: "center" }, number: { fontSize: 24, fontWeight: "600", color: ui.ink, fontVariant: ["tabular-nums"] }, divider: { height: 24, width: 1, backgroundColor: ui.line, marginRight: 20 },
  resume: { marginVertical: 20, padding: 18, borderRadius: 14, backgroundColor: ui.surface, borderWidth: 1, borderColor: ui.line },
  bigNumber: { fontSize: 40, lineHeight: 44, fontWeight: "700", color: ui.ink, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  bigUnit: { fontSize: 17, lineHeight: 30, fontWeight: "600", color: ui.ink },
  next: { paddingVertical: 24, borderBottomWidth: 1, borderColor: ui.line }, actionTitle: { fontSize: 24, lineHeight: 32, fontWeight: "700", color: ui.ink, marginBottom: 8, letterSpacing: -0.6 },
  track: { height: 4, borderRadius: 2, backgroundColor: ui.line, marginBottom: 14, overflow: "hidden" }, fill: { height: 4, backgroundColor: ui.ink },
  section: { paddingTop: 28 }, sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  scheduleRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, minHeight: 56, borderBottomWidth: 1, borderColor: ui.line }, time: { width: 44, fontSize: 13, fontWeight: "600", color: ui.ink, fontVariant: ["tabular-nums"] }, dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: ui.ink }, itemName: { flex: 1, fontSize: 16, lineHeight: 23, color: ui.ink },
  utility: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, marginTop: 24, backgroundColor: ui.subtle, borderRadius: 10 }, utilityTitle: { fontSize: 15, lineHeight: 23, fontWeight: "600", color: ui.ink },
  importRow: { flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap", minHeight: 56, marginTop: 12 },
});
