import React, { useRef, useState } from "react";
import { canFallThrough, skipStop } from "../../../../cantGo";
import { applyChatDays as withDays, editSnapshot } from "../../../../manualEditing";
import { placeText } from "../../../../placeText";
import { editHaptic } from "../../../../haptics";
import { whenLabel } from "../../../../timeOfDay";
import { airportCity, cityLabel, cityName, citiesOn, tripSegments } from "../../../../segments";
import { TaskRow } from "../../../../taskRow";
import { TripOverview } from "../../../../overviewUI";
import { nextPostToReview, reviewProgress } from "../../../../inspirationProgress";
import { useRouter } from "expo-router";
import { Text, Pressable, View, Image, StyleSheet, Linking, ScrollView } from "react-native";
import { entryLocation, navigationUrl } from "../../../../routing";
import { planningModes } from "../../../../planner";
import { Ionicons } from "@expo/vector-icons";
import { Page, H, P, Action } from "../../../../ui";
import { cover, tripDates, tripState, dateLabel } from "../../../../data";
import { imageSource } from "../../../../images";
import { useTrips } from "../../../../store";
import { ui } from "../../../../theme";
import { useTripParams } from "../../../../route";
import { useInbox } from "../../../../inboxStore";
import { shoppingCounts } from "../../../../shopping";
import { tipList } from "../../../../postReading";
import { prepTips } from "../../../../tips";
import { TipList } from "../../../../tipsUI";
import { Sheet } from "../../../../sheet";
import { TripShareSheet, useTripShare } from "../../../../tripShareUI";
export default function Home() {
  const { tripId } = useTripParams();
  const router = useRouter();
  const { trips } = useTrips();
  const inbox = useInbox();
  const { setVisit, applyChatDays, undoManualEdit } = useTrips();
  const [route, setRoute] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  // The stop just skipped; 되돌리기 shows until the schedule changes again.
  const [skipped, setSkipped] = useState<{ name: string; kept: boolean; snapshot: string }>();
  const [skipError, setSkipError] = useState("");
  const skippedAt = useRef(0);
  const [shareOpen, setShareOpen] = useState(false);
  const { share } = useTripShare(tripId);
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
  // 다음: today's first stop not yet done (or the first day's first stop before the trip).
  const nextUp = next ? (isToday ? next.items.find((e) => !e.visitedOn) : next.items[0]) : undefined;
  const after = next && nextUp ? next.items.slice(next.items.indexOf(nextUp) + 1).filter((e) => !e.visitedOn) : [];
  const nextLocation = nextUp ? entryLocation(nextUp) : undefined;
  function skip() {
    // The next stop's button lands in the same place, so a double tap must not skip that one too.
    if (!trip || !next || !nextUp || Date.now() - skippedAt.current < 700) return;
    const change = skipStop(trip, next.date, nextUp.id);
    // A booking: the 못 가게 됐어요 sheet says it still has to be cancelled.
    if (!change) return router.navigate({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date: next.date, cantGo: nextUp.id } });
    const after = withDays([trip], trip.id, change.days, editSnapshot(trip), change.returned).trips[0];
    const r = applyChatDays(trip.id, change.days, editSnapshot(trip), change.returned);
    setSkipError(r.ok ? "" : "건너뛰지 못했어요. 다시 눌러 주세요.");
    if (!r.ok) return;
    skippedAt.current = Date.now();
    editHaptic();
    setSkipped({ name: placeText(nextUp.name), kept: change.returned.length > 0, snapshot: editSnapshot(after) });
  }
  const canUndoSkip = !!skipped && skipped.snapshot === editSnapshot(trip);
  const cities = tripSegments(trip);
  const hereIndex = travelling ? cities.map((c) => c.start <= localDate && localDate <= c.end).lastIndexOf(true) : -1;
  const nextFlight = (trip.planning?.flights || [])
    .filter((f) => !f.pending && (f.departDate || f.date) >= localDate)
    .sort((x, y) => `${x.departDate || x.date} ${x.departTime || x.time || ""}`.localeCompare(`${y.departDate || y.date} ${y.departTime || y.time || ""}`))[0];
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const todos: React.ReactNode[] = [];
  if (past) todos.push(<TaskRow key="journal" icon="book-outline" text="여행을 기록으로 남기기" action="기록" onPress={() => go("journal")} />);
  if (!past && trip.planDraft) todos.push(<TaskRow key="draft" icon="sparkles-outline" text="만들어진 AI 제안" action="검토하기" onPress={plan} />);
  if (resumePosts && nextPost) todos.push(<TaskRow key="posts" icon="albums-outline" text={`안 본 게시물 ${review.left.length}`} action="이어서 보기" label={`안 본 게시물 ${review.left.length}개 이어서 보기`} onPress={openNextPost} />);
  if (!past && needsAddress) todos.push(<TaskRow key="addr" icon="location-outline" text={`주소 확인 필요 ${needsAddress}`} action="확인하기" onPress={() => go("candidates")} />);
  if (!past && needsPlan && !trip.planDraft) todos.push(<TaskRow key="plan" icon="sparkles-outline" text={`모은 장소 ${trip.candidates.length}곳으로 일정 만들기`} action="AI 계획" onPress={plan} />);
  const prep = prepTips(tipList(inbox.state), trip, localDate);
  if (prep.length) todos.push(<TaskRow key="prep" icon="bulb-outline" text={`출발 전 챙길 것 ${prep.length}`} action="보기" onPress={() => setPrepOpen(true)} />);
  if (!trip.candidates.length) todos.push(<TaskRow key="ig" icon="logo-instagram" text="가고 싶은 장소 모으기" action="가져오기" onPress={() => router.push({ pathname: "/trip/[tripId]/instagram", params: { tripId } })} />);
  const shortcut = (icon: React.ComponentProps<typeof Ionicons>["name"], label: string, detail: string, onPress: () => void, a11y?: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y || label} onPress={onPress} style={styles.shortcut}>
      <View style={[styles.shortcutIcon, icon === "sparkles-outline" && { backgroundColor: ui.lemon }]}><Ionicons name={icon} size={20} color={ui.blue} /></View>
      <Text style={styles.shortcutLabel} numberOfLines={1}>{label}</Text>
      <Text style={styles.shortcutDetail} numberOfLines={1}>{detail}</Text>
    </Pressable>
  );
  return <Page>
    <Pressable accessibilityRole="button" accessibilityLabel="여행 정보 수정 · 대표 사진 변경" onPress={edit} style={styles.hero}>
      <Image source={imageSource(trip.coverUri || cover(trip.city))} style={StyleSheet.absoluteFill} />
      <View style={styles.heroShade} />
      <View style={styles.heroEdit}><Ionicons name="pencil" size={16} color="#fff" /></View>
      <View style={styles.heroText}>
        <Text style={styles.heroStatus}>{status}</Text>
        <Text style={styles.heroName} numberOfLines={2}>{trip.name}</Text>
        <Text style={styles.heroDates}>{tripDates(trip)}</Text>
      </View>
    </Pressable>
    {!past && (travelling && cities.length > 1 ? <View style={styles.section}>
      <Text style={styles.sectionTitle}>경로</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 4 }}>
        {cities.map((c, i) => {
          const here = i === hereIndex;
          const done = hereIndex >= 0 && i < hereIndex;
          return <View key={c.id} style={styles.stop}>
            <View style={styles.stopRail}>
              <View style={[styles.stopLine, i === 0 && { opacity: 0 }]} />
              <View style={[styles.stopDot, done && styles.stopDone, here && styles.stopHere]}>
                {here && <Ionicons name="location" size={14} color="#fff" />}
              </View>
              <View style={[styles.stopLine, i === cities.length - 1 && { opacity: 0 }]} />
            </View>
            <Text style={[styles.stopCity, here && { color: ui.blue }, done && { color: ui.muted }]} numberOfLines={1}>{cityName(c.city)}</Text>
            <Text style={styles.stopDates}>{`${md(c.start)}–${md(c.end)}`}</Text>
          </View>;
        })}
      </ScrollView>
      {!!nextFlight && <Text style={[styles.body, { marginTop: 12 }]}>{`다음 이동 · ${md(nextFlight.departDate || nextFlight.date)}${nextFlight.departTime || nextFlight.time ? ` ${nextFlight.departTime || nextFlight.time}` : ""}${nextFlight.toAirport && airportCity(nextFlight.toAirport) ? ` ${cityName(airportCity(nextFlight.toAirport)?.city || "")}행` : ""}${nextFlight.number ? ` ${nextFlight.number}` : ""}`}</Text>}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: route }} onPress={() => setRoute(!route)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text style={styles.link}>{route ? "접기" : "전체 경로 · 숙소·항공 보기"}</Text>
        <Ionicons name={route ? "chevron-up" : "chevron-down"} size={16} color={ui.blue} />
      </Pressable>
      {route && <TripOverview trip={trip} />}
    </View> : <TripOverview trip={trip} />)}
    {!!next && !past && <View style={styles.band}>
      <Text style={styles.sectionTitle}>{isToday ? "오늘" : dateLabel(next.date)}</Text>
      {nextUp ? <>
        <Text style={styles.nextLabel}>{`다음 · ${whenLabel(trip, next.date, nextUp)}`}</Text>
        <Text style={styles.nextName} numberOfLines={2}>{nextUp.name}</Text>
        <View style={styles.nextButtons}>
          {!!nextLocation && <Pressable accessibilityRole="button" accessibilityLabel={`${nextUp.name} 길찾기`} onPress={() => Linking.openURL(navigationUrl(nextLocation, planningModes(trip.planning)[0])).catch(() => undefined)} style={styles.bigButton}>
            <Ionicons name="navigate" size={20} color={ui.ink} /><Text style={styles.bigText}>길찾기</Text>
          </Pressable>}
          {isToday && canFallThrough(trip, next.date, nextUp) && <Pressable accessibilityRole="button" accessibilityLabel={`${nextUp.name} 건너뛰기`} onPress={skip} style={styles.bigButton}>
            <Text style={styles.bigText}>건너뛰기</Text>
          </Pressable>}
          {isToday && <Pressable accessibilityRole="button" accessibilityLabel={`${nextUp.name} 완료`} onPress={() => setVisit(trip.id, next.date, nextUp.id, true)} style={[styles.bigButton, styles.bigPrimary]}>
            <Ionicons name="checkmark" size={20} color="#fff" /><Text style={[styles.bigText, { color: "#fff" }]}>완료</Text>
          </Pressable>}
        </View>
        {after.slice(0, 3).map((item) => <View key={item.id} style={styles.afterRow}><Text style={styles.time}>{whenLabel(trip, next.date, item)}</Text><Text style={styles.itemName} numberOfLines={1}>{item.name}</Text></View>)}
      </> : <Text style={styles.body}>{next.items.length ? "오늘 일정을 다 마쳤어요." : "아직 일정이 없어요."}</Text>}
      {!!skipError && <Text accessibilityRole="alert" style={[styles.body, { color: ui.danger }]}>{skipError}</Text>}
      {skipped && canUndoSkip && <View accessibilityLiveRegion="polite" style={styles.skipped}>
        <Text style={styles.skippedText} numberOfLines={2}>{`${skipped.name} 건너뜀${skipped.kept ? " · 가고 싶은 곳에 남겨 뒀어요" : ""}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`${skipped.name} 건너뛰기 되돌리기`} onPress={() => { undoManualEdit(trip.id); setSkipped(undefined); }} style={styles.undo}>
          <Text style={styles.link}>되돌리기</Text>
        </Pressable>
      </View>}
      <Pressable accessibilityRole="button" accessibilityLabel="일정 탭 열기" onPress={() => go("itinerary")} style={styles.outline}>
        <Text style={styles.outlineText}>{isToday ? `오늘 일정 전체 · ${next.items.length}곳` : `일정 보기 · ${next.items.length}곳`}</Text>
        <Ionicons name="chevron-forward" size={18} color={ui.ink} />
      </Pressable>
    </View>}
    {todos.length > 0 && <View style={styles.section}><Text style={styles.sectionTitle}>할 일</Text>{todos}</View>}
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>바로가기</Text>
      <View style={styles.shortcuts}>
        {!past && shortcut("sparkles-outline", "AI 계획", "조건·다시 짜기", plan, "여행 조건 입력하고 AI로 계획")}
        {shortcut("bookmarks-outline", "저장한 곳", `${trip.candidates.length}곳`, () => router.push({ pathname: "/places", params: { trip: trip.id } }), "저장한 곳 모아보기")}
        {shortcut("bag-handle-outline", "쇼핑", shop.total ? `살 것 ${shop.left}` : "추가하기", openShopping, `쇼핑 리스트 열기, 살 것 ${shop.left}개, 구매완료 ${shop.bought}개`)}
      </View>
      <View style={{ marginTop: 8 }}>
        <TaskRow icon="share-outline" text="동행자에게 링크로 보내기" action="" detail={share ? "켜짐" : undefined} label={share ? "동행자에게 링크로 보내기, 링크 켜짐" : "동행자에게 링크로 보내기"} onPress={() => setShareOpen(true)} />
      </View>
    </View>
    <Sheet visible={prepOpen} title="출발 전 챙길 것" onClose={() => setPrepOpen(false)}>
      <TipList tips={prep} />
    </Sheet>
    <TripShareSheet trip={trip} visible={shareOpen} onClose={() => setShareOpen(false)} />
  </Page>;
}
const styles = StyleSheet.create({
  hero: { marginHorizontal: -20, marginTop: -20, height: 220, justifyContent: "flex-end", backgroundColor: ui.ink, overflow: "hidden" },
  heroShade: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.38)" },
  heroEdit: { position: "absolute", top: 16, right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  heroText: { padding: 20 },
  heroStatus: { color: "#fff", fontSize: 16, fontWeight: "700", opacity: 0.95, marginBottom: 4 },
  heroName: { color: "#fff", fontSize: 30, lineHeight: 38, fontWeight: "800", letterSpacing: -0.6 },
  heroDates: { color: "#fff", fontSize: 16, opacity: 0.9, marginTop: 2 },
  band: { marginHorizontal: -20, marginTop: 28, paddingHorizontal: 20, paddingTop: 24, borderTopWidth: 1, paddingBottom: 20, backgroundColor: ui.surface, borderBottomWidth: 1, borderColor: ui.line },
  section: { paddingTop: 28 },
  sectionTitle: { fontSize: 22, lineHeight: 30, fontWeight: "800", color: ui.ink, marginBottom: 10, letterSpacing: -0.4 },
  nextLabel: { fontSize: 16, fontWeight: "600", color: ui.muted },
  nextName: { fontSize: 26, lineHeight: 34, fontWeight: "800", color: ui.ink, marginTop: 4, letterSpacing: -0.5 },
  nextButtons: { flexDirection: "row", gap: 10, marginTop: 16, marginBottom: 12 },
  bigButton: { flex: 1, minHeight: 52, borderRadius: 16, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
  bigPrimary: { backgroundColor: ui.blue, borderColor: ui.blue },
  bigText: { fontSize: 17, fontWeight: "700", color: ui.ink },
  afterRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 40 },
  time: { width: 48, fontSize: 16, fontWeight: "600", color: ui.muted },
  itemName: { flex: 1, fontSize: 17, lineHeight: 24, color: ui.ink },
  skipped: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, minHeight: 44 },
  skippedText: { flex: 1, fontSize: 16, lineHeight: 22, color: ui.muted },
  undo: { minHeight: 44, paddingLeft: 12, justifyContent: "center" },
  body: { fontSize: 17, lineHeight: 26, color: ui.ink, marginBottom: 4 },
  outline: { marginTop: 12, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: ui.line, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  outlineText: { fontSize: 17, fontWeight: "700", color: ui.ink },
  stop: { width: 96, alignItems: "center" },
  stopRail: { flexDirection: "row", alignItems: "center", alignSelf: "stretch", height: 28 },
  stopLine: { flex: 1, height: 2, backgroundColor: ui.line },
  stopDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: ui.ink, backgroundColor: ui.bg },
  stopDone: { backgroundColor: ui.muted, borderColor: ui.muted },
  stopHere: { width: 28, height: 28, borderRadius: 14, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" },
  stopCity: { fontSize: 17, fontWeight: "700", color: ui.ink, marginTop: 6 },
  stopDates: { fontSize: 16, color: ui.muted },
  strip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 10 },
  stripCity: { fontSize: 18, fontWeight: "600", color: ui.ink },
  stripHere: { fontWeight: "800", color: ui.blue, textDecorationLine: "underline" },
  link: { fontSize: 16, fontWeight: "700", color: ui.blue },
  shortcuts: { flexDirection: "row", gap: 10 },
  shortcut: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: ui.surface,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  shortcutIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: ui.subtle, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  shortcutLabel: { fontSize: 16, fontWeight: "700", color: ui.ink },
  shortcutDetail: { fontSize: 16, color: ui.muted, marginTop: 2 },
});
