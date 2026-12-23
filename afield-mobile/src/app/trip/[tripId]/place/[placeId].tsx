import { placeText } from "../../../../placeText";
import { cityName, searchCities } from "../../../../segments";
import { multiCity, placeCity } from "../../../../tripCity";
import { shownWhen } from "../../../../moveDay";
import React, { useEffect, useMemo, useState } from "react";
import { Text, View, FlatList, Pressable, Linking, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Page, H, P, Label, Action, Field, s } from "../../../../ui";
import { Sheet } from "../../../../sheet";
import { MoreDays, PlaceVisits } from "../../../../moreDays";
import { MoveDay } from "../../../../moveDayUI";
import { editSnapshot } from "../../../../manualEditing";
import { editHaptic } from "../../../../haptics";
import { datesText, placeDates } from "../../../../savedSearch";
import { PlaceSearch } from "../../../../placeSearch";
import { ActivityBadge } from "../../../../activityUI";
import { inferActivity } from "../../../../activities";
import { localToday } from "../../../../planner";
import { suggestedVisitTime } from "../../../../planning";
import { navigationUrl, placePageUrl } from "../../../../routing";
import { postLink, platformLabel, platformOf } from "../../../../capture";
import { useTripParams } from "../../../../route";
import { dateLabel, tripPlaces } from "../../../../data";
import type { ImportedPlace, Place as PlaceInfo } from "../../../../data";
import { useTrips } from "../../../../store";
import { setPendingUndo, takePendingUndo } from "../../../../candidateUndo";
import { RevisitButton } from "../../../../revisitUI";
import { placeNoteFromPost } from "../../../../instagram";
import { COMMON_TIMES, TimeFields } from "../../../../timeField";
import { ui } from "../../../../theme";
import { canFallThrough } from "../../../../cantGo";
import { KindPicker } from "../../../../kindPicker";
import { chapterLabel, guessChapters, placeKey } from "../../../../placeBook";
import { entryPlace, entryPosts } from "../../../../entryPlace";
import { PlaceHero } from "../../../../placeHero";
import { photoTarget } from "../../../../placePhotos";
import { PlaceHoursBlock } from "../../../../placeHoursUI";
import { PlaceMap } from "../../../../placeMap";
import { usePlaceBookOverrides } from "../../../../placeBookStore";
import { PlaceShopping } from "../../../../shoppingUI";
import { addressProgress, checkingPost, nextToConfirm } from "../../../../addressCheck";
import { AddressBar, AddressRows } from "../../../../addressCheckUI";
import type { GoogleMatch } from "../../../../matching";
// Moving on to the post's next place swaps the place in the same screen: start it fresh.
export default function PlaceScreen() {
  const { placeId } = useTripParams();
  return <Place key={placeId} />;
}
function Place() {
  const {
    tripId,
    placeId,
    date: initialDate,
    entryId,
    returnTo,
    addToDay,
    postId: fromPost,
    notice,
  } = useTripParams();
  const router = useRouter();
  const { trips, saveCandidate, place, confirmPlace, setPlaceNote, removeCandidate, restoreCandidate, setVisit, setEntryLine, applyChatDays } =
    useTrips();
  const trip = trips.find((t) => t.id === tripId);
  // A stop with no saved place behind it: the same screen, filled from the stop itself.
  const stop = entryPlace(trip, placeId);
  const info = (stop || tripPlaces(trip).find((p) => p.id === placeId)) as PlaceInfo | ImportedPlace | undefined;
  const stopPosts = useMemo(() => entryPosts(trip, placeId), [trip, placeId]);
  const [timing, setTiming] = useState<"ai" | "fixed">(
    addToDay === "1" ? "fixed" : "ai",
  );
  const [date, setDate] = useState(initialDate || "");
  const [time, setTime] = useState("");
  const [timeEdited, setTimeEdited] = useState(false);
  const [message, setMessage] = useState("");
  const [addOpen, setAddOpen] = useState(addToDay === "1");
  const [moreOpen, setMoreOpen] = useState(false);
  // The visit whose day is being changed.
  const [moveFor, setMoveFor] = useState<{ date: string; id: string } | null>(null);
  const [addressOpen, setAddressOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [removeMessage, setRemoveMessage] = useState("");
  const [manualName, setManualName] = useState(info?.name || "");
  const [manualQuery, setManualQuery] = useState(info?.query || "");
  const savedNote = stop ? stop.line : info && "note" in info ? info.note || "" : "";
  const [note, setNote] = useState(savedNote);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [kindOpen, setKindOpen] = useState(false);
  // A tapped search result waits here until the traveler presses 이 주소로 확인; leaving drops it.
  const [picked, setPicked] = useState<GoogleMatch>();
  // The city chip the traveler tapped while searching.
  const [cityPick, setCityPick] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const kinds = usePlaceBookOverrides();
  // Arrived here because the previous place was taken out: 되돌리기 sits in the notice.
  const [undo] = useState(() => (notice ? takePendingUndo() : undefined));
  useEffect(() => {
    if (info) {
      setManualName(info.name);
      setManualQuery(info.query);
    }
  }, [info?.id]);
  // The memo draft: the saved memo, else the post's own words (data may load after first render).
  useEffect(() => {
    if (info && !note) setNote(savedNote || suggestedNote());
  }, [info?.id]);
  if (!info || !trip)
    return (
      <Page>
        <H>장소를 찾을 수 없어요</H>
      </Page>
    );
  const saved = trip.candidates.includes(placeId);
  const kindsPicked = kinds.overrides.chapters[placeKey(placeText(info.name))];
  const shownKinds =
    kindsPicked || guessChapters({ name: placeText(info.name), category: info.category, note: savedNote, description: info.description });
  const imported = "matchStatus" in info;
  const confirmed = !imported || info.matchStatus === "confirmed";
  const selectedDay = trip.days.find((d) => d.date === date) || trip.days[0];
  const selected = selectedDay?.date;
  const visitTime = timeEdited ? time : suggestedVisitTime(selectedDay);
  // Opened from a stop: that very stop, even when it is not linked to this saved place yet.
  const isHere = (e: { id: string; placeId?: string; location?: { placeId?: string } }) =>
    (e.placeId || e.location?.placeId) === placeId || `entry:${e.id}` === placeId || (!!entryId && e.id === entryId);
  const scheduled = trip.days.filter((d) => d.items.some(isHere));
  const visits = trip.days.flatMap((d) => d.items.filter(isHere).map((entry) => ({ date: d.date, entry })));
  const sources = stop
    ? stopPosts.posts
    : imported
    ? trip.inspirations?.filter((p) => info.sourcePostIds.includes(p.id)) || []
    : [];
  const suggestedNote = () => {
    for (const p of sources) {
      const n = placeNoteFromPost(p, info!.name);
      if (n) return n;
    }
    return "";
  };
  // The same city the lists sort it under, read from its address first (not the old default area).
  const city = placeCity(trip, info) || (multiCity(trip) ? "" : info.area || trip.city);
  const pickedCity = picked && multiCity(trip) ? placeCity(trip, { ...info, address: picked.address, ...(cityPick ? { city: cityPick } : {}) }) : "";
  const postId = checkingPost(trip, placeId, fromPost);
  const progress = addressProgress(trip, postId);
  const nextPlace = nextToConfirm(trip, postId, placeId);
  const openPlace = (id: string, notice = "") =>
    router.replace({
      pathname: "/trip/[tripId]/place/[placeId]",
      params: { tripId, placeId: id, postId, returnTo, date: initialDate, ...(notice ? { notice } : {}) },
    });
  function accept(details: {
    name: string;
    query: string;
    address: string;
    googlePlaceId?: string;
  }) {
    // The memo first: if this turns out to be a place already saved, it travels with the merge.
    if (note.trim() !== savedNote) setPlaceNote(tripId, placeId, note);
    const result = confirmPlace(tripId, placeId, { ...details, ...(cityPick ? { city: cityPick } : {}) });
    setMessage(result.message);
    // Several places in one post: go straight on to the next one still to check.
    if (result.ok && !confirmed && nextPlace && addToDay !== "1")
      return openPlace(
        nextPlace.id,
        result.mergedInto ? result.message : `‘${placeText(details.name)}’ 주소를 확인했어요`,
      );
    if (result.ok && result.mergedInto) {
      router.replace({
        pathname: "/trip/[tripId]/place/[placeId]",
        params: { tripId, placeId: result.mergedInto, returnTo, date: initialDate },
      });
      return;
    }
    if (result.ok) {
      setManualName(details.name);
      setManualQuery(details.query);
      setAddressOpen(false);
      setShowSearch(false);
      setPicked(undefined);
    }
  }
  const list = () =>
    router.dismissTo({
      pathname: "/trip/[tripId]/(tabs)/candidates",
      params: { tripId, returnTo, date: initialDate },
    });
  function add() {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(visitTime)) {
      setMessage("방문 시간을 골라 주세요.");
      return;
    }
    const result = place(
      tripId,
      placeId,
      info!.name,
      selected || "",
      visitTime,
    );
    setMessage(result.message);
    if (result.ok) {
      setAddOpen(false);
      router.dismissTo({
        pathname: "/trip/[tripId]/itinerary",
        params: { tripId, date: selected, addedPlace: placeId },
      });
    }
  }
  function addDays(visits: { date: string; time: string }[]) {
    // Check every day first, so either all of them are added or none.
    for (const v of visits) {
      const clash = trip!.days.find((d) => d.date === v.date)?.items.find((e) => e.time === v.time);
      if (!v.time) return `${datesText([v.date])} 방문 시간을 골라 주세요.`;
      if (clash) return `${datesText([v.date])} ${v.time}에는 ‘${placeText(clash.name)}’이 있어요. 다른 시간을 골라 주세요.`;
    }
    for (const v of visits) {
      const r = place(tripId, placeId, info!.name, v.date, v.time);
      if (!r.ok) return r.message;
    }
    setMoreOpen(false);
    setMessage(`${datesText(visits.map((v) => v.date))}에도 추가했어요.`);
    return "";
  }
  // Search inside the app first: picking a result fills the name and address, no trip out to
  // Google Maps and back with a copied address. Typing an address stays as a fallback.
  const editor = (
    <View>
      {picked ? (
        <View style={ps.picked}>
          <Text style={{ fontSize: 16, color: ui.lemonInk }}>이곳이 맞나요?</Text>
          <Text style={{ fontSize: 20, lineHeight: 27, fontWeight: "800", color: ui.ink, marginTop: 6 }}>{picked.name}</Text>
          <Text selectable style={{ fontSize: 16, lineHeight: 23, color: ui.ink, marginTop: 4 }}>{picked.address}</Text>
          {!!pickedCity && (
            <Text style={{ fontSize: 16, lineHeight: 23, color: ui.lemonInk, marginTop: 4 }}>{cityName(pickedCity)}에 저장돼요</Text>
          )}
          <Action
            title="지도에서 보기 ↗"
            tone="link"
            onPress={() =>
              Linking.openURL(
                placePageUrl(picked),
              ).catch(() => setMessage("지도를 열지 못했어요."))
            }
          />
          <Action title={confirmed ? "이 주소로 바꾸기" : "이 주소로 확인"} tone="primary" onPress={() => accept(picked)} />
          <Action title="다른 곳 찾기" tone="secondary" onPress={() => setPicked(undefined)} />
        </View>
      ) : (
        <PlaceSearch
          city={trip.city}
          country={trip.country}
          choices={searchCities(trip)}
          startCity={cityPick || city}
          onCity={setCityPick}
          name={manualName}
          onNameChange={setManualName}
          onSelect={(match) => {
            setMessage("");
            setShowSearch(false);
            setPicked(match);
          }}
          hint={`결과를 누르고 ‘${confirmed ? "이 주소로 바꾸기" : "이 주소로 확인"}’을 눌러야 저장돼요.`}
        />
      )}
      <Label>메모·설명</Label>
      <Field
        accessibilityLabel="장소 메모"
        placeholder="게시물 설명이나 메모 · 예: 친구 추천, 주말 브런치만"
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={1000}
        style={{ minHeight: 72, textAlignVertical: "top" }}
      />
      {!picked && (
        <Action
          title={showSearch ? "직접 입력 닫기" : "검색에 없으면 주소 직접 입력"}
          tone="link"
          onPress={() => setShowSearch(!showSearch)}
        />
      )}
      {showSearch && (
        <>
          <Label>장소 이름</Label>
          <Field
            accessibilityLabel="확인할 장소 이름"
            value={manualName}
            onChangeText={setManualName}
            maxLength={80}
          />
          <Label>주소</Label>
          <Field
            accessibilityLabel="확인할 지도 검색어"
            placeholder="주소 · 도시 포함"
            value={manualQuery}
            onChangeText={setManualQuery}
            maxLength={300}
            multiline
            scrollEnabled={false}
          />
          <Action
            title={confirmed ? "이 주소로 바꾸기" : "이 주소로 확인"}
            tone="primary"
            disabled={!manualName.trim() || !manualQuery.trim()}
            onPress={() =>
              accept({ name: manualName, query: manualQuery, address: manualQuery })
            }
          />
        </>
      )}
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={{ color: ui.danger, marginVertical: 12 }}
        >
          {message}
        </Text>
      )}
    </View>
  );
  // Opened from a day of the schedule: this visit, so the screen leads with what you do there.
  const hereDay = trip.days.find((d) => d.date === initialDate) ||
    // On several days: today's visit, else the next one still to come.
    scheduled.find((d) => d.date === localToday()) ||
    scheduled.find((d) => d.date > localToday() && d.items.some((e) => isHere(e) && !e.visitedOn)) ||
    scheduled[0];
  const hereEntry = hereDay?.items.find((e) => e.id === entryId) || hereDay?.items.find(isHere);
  const saveNote = () =>
    stop && hereDay && hereEntry ? setEntryLine(tripId, hereDay.date, hereEntry.id, note) : setPlaceNote(tripId, placeId, note);
  const meta = [
    city ? cityName(city) : "도시 미정",
    hereDay && hereEntry
      ? `${dateLabel(hereDay.date)} ${shownWhen(trip, hereDay.date, hereEntry)}`
      : scheduled.length
        ? `일정 · ${datesText(scheduled.map((d) => d.date))}`
        : confirmed
          ? "일정에 없음"
          : "주소 확인 필요",
  ].filter(Boolean).join(" · ");
  const directions = () =>
    Linking.openURL(
      navigationUrl({ label: info.name, query: info.query, description: info.description }),
    ).catch(() => setMessage("경로를 열지 못했어요."));
  const openMap = () =>
    Linking.openURL(
      placePageUrl({ name: info.name, query: info.query, googlePlaceId: "googlePlaceId" in info ? info.googlePlaceId : undefined }),
    ).catch(() => setMessage("지도를 열지 못했어요."));
  const openAdd = () => {
    setMessage("");
    setAddOpen(true);
  };
  const save = () => {
    const r = saveCandidate(tripId, placeId);
    setMessage(r.message);
    if (r.ok) setJustSaved(true);
  };
  const remove = () => {
    const r = removeCandidate(tripId, placeId);
    if (!r.ok || !r.removed) return setRemoveMessage(r.message);
    setPendingUndo({ text: `‘${placeText(info.name)}’을 뺐어요`, removed: r.removed });
    if (!confirmed && nextPlace) return openPlace(nextPlace.id, `‘${placeText(info.name)}’을 뺐어요`);
    list();
  };
  const menu = (
    [
      hereEntry && hereDay && !hereEntry.visitedOn && ["calendar-outline", "날짜 변경", () =>
        // The menu has to be gone before the next sheet can open (iOS shows one at a time).
        setTimeout(() => setMoveFor({ date: hereDay.date, id: hereEntry.id }), 400)],
      hereEntry && hereDay && canFallThrough(trip, hereDay.date, hereEntry) && ["close-circle-outline", "못 가게 됐어요 · 대안 보기", () =>
        router.dismissTo({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date: hereDay.date, cantGo: hereEntry.id } })],
      hereEntry && hereDay && ["swap-horizontal-outline", "다른 장소로 바꾸기", () =>
        router.push({ pathname: "/trip/[tripId]/entry/[entryId]", params: { tripId, date: hereDay.date, entryId: hereEntry.id } })],
      confirmed && !hereEntry && !saved && ["navigate-outline", "길찾기", directions],
      imported && confirmed && ["create-outline", "주소 수정", () => { setMessage(""); setPicked(undefined); setCityPick(""); setAddressOpen(true); }],
      saved && ["remove-circle-outline", "가고 싶은 곳에서 빼기", remove],
    ].filter(Boolean) as [React.ComponentProps<typeof Ionicons>["name"], string, () => void][]
  );
  // The next step stays at the bottom: 완료 for a stop on the schedule, 일정에 넣기 for a saved place.
  const footer = (confirmed || !!hereEntry || !saved) && (
    <>
      {!!message && !addOpen && !addressOpen && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.muted, marginBottom: 8 }}>
          {message}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 10 }}>
        {!hereEntry && !saved ? (
          <BarButton icon="bookmark-outline" title="가고 싶은 곳에 저장" primary={!confirmed} onPress={save} />
        ) : (
          confirmed && <BarButton icon="navigate-outline" title="길찾기" label={`${placeText(info.name)} 길찾기`} onPress={directions} />
        )}
        {hereEntry && hereDay ? (
          <BarButton
            icon={hereEntry.visitedOn ? "checkmark-circle" : "checkmark"}
            title={hereEntry.visitedOn ? "완료함" : "완료"}
            label={`${placeText(info.name)} ${hereEntry.visitedOn ? "완료 취소" : "완료"}`}
            checked={!!hereEntry.visitedOn}
            primary={!hereEntry.visitedOn}
            onPress={() => setVisit(tripId, hereDay.date, hereEntry.id, !hereEntry.visitedOn)}
          />
        ) : (
          confirmed && <BarButton icon="calendar-outline" title="일정에 넣기" primary onPress={openAdd} />
        )}
      </View>
    </>
  );
  const kindRow = saved && (
            <InfoRow icon="pricetag-outline" label="종류" accessibilityLabel="종류 바꾸기" onPress={() => setKindOpen(true)}>
              <Text style={ps.value}>{shownKinds.map(chapterLabel).join(" · ")}</Text>
            </InfoRow>
          );
  // A written memo is why the place was saved, so it reads first; an empty one waits below the facts.
  const memo = (imported || !!stop) && confirmed && !addressOpen && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>메모</Text>
          {noteOpen ? (
            <>
              <Field
                accessibilityLabel="장소 메모"
                placeholder="메모 · 예: 친구 추천, 주말 브런치만, 2층 창가"
                value={note}
                onChangeText={setNote}
                multiline
                autoFocus
                maxLength={stop ? 500 : 1000}
                style={{ minHeight: 72, textAlignVertical: "top", marginBottom: 4 }}
              />
              <View style={{ flexDirection: "row", gap: 20 }}>
                <Action
                  title="메모 저장"
                  tone="link"
                  onPress={() => {
                    const r = saveNote();
                    setMessage(r.message);
                    if (r.ok) setNoteOpen(false);
                  }}
                />
                <Action
                  title="취소"
                  tone="link"
                  onPress={() => {
                    setNote(savedNote);
                    setNoteOpen(false);
                  }}
                />
              </View>
            </>
          ) : savedNote ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`메모: ${savedNote}. 눌러서 수정`}
              onPress={() => {
                setNote(savedNote);
                setNoteOpen(true);
              }}
            >
              <Text selectable style={{ fontSize: 16, lineHeight: 24, color: ui.ink }}>
                {savedNote}
              </Text>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.muted, marginTop: 6 }}>메모 수정</Text>
            </Pressable>
          ) : (
            <Action
              title="＋ 메모·설명 추가"
              tone="link"
              onPress={() => {
                // Places saved before memos existed: start from the post's own words.
                if (!note) setNote(suggestedNote());
                setNoteOpen(true);
              }}
            />
          )}
        </View>
      );
  return (
    <Page footer={footer || undefined}>
      {/* While the address is still being checked the form matters more: no empty picture band. */}
      {(confirmed || !!info.image) && <PlaceHero name={placeText(info.name)} image={info.image} photo={photoTarget(info, confirmed)} kind={shownKinds[0]} />}
      {progress.total > 1 && (!confirmed || !!fromPost) && (
        <AddressBar
          done={progress.done}
          total={progress.total}
          right={
            <Pressable accessibilityRole="button" accessibilityLabel="이 게시물의 장소 목록 보기" hitSlop={8} onPress={() => setListOpen(true)}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink, textDecorationLine: "underline" }}>목록 보기</Text>
            </Pressable>
          }
        />
      )}
      {!!notice && (
        <View accessibilityRole="alert" style={ps.notice}>
          <Ionicons name="checkmark-circle" size={20} color={ui.ink} />
          <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: ui.ink }}>{notice}</Text>
          {!!undo?.removed && (
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => {
                const r = restoreCandidate(undo.removed!);
                if (r.ok) openPlace(undo.removed!.placeId);
                else setMessage(r.message);
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink, textDecorationLine: "underline" }}>되돌리기</Text>
            </Pressable>
          )}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, fontSize: 27, lineHeight: 35, fontWeight: "800", letterSpacing: -0.6, color: ui.ink }}
        >
          {placeText(info.name)}
        </Text>
        {menu.length > 1 && (
          <Pressable accessibilityRole="button" accessibilityLabel="더 보기" onPress={() => setMenuOpen(true)} style={ps.more}>
            <Ionicons name="ellipsis-horizontal" size={20} color={ui.ink} />
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 16, flexWrap: "wrap" }}>
        <ActivityBadge value={inferActivity(info.name, info.category)} />
        <Text style={{ fontSize: 16, color: ui.muted, flexShrink: 1 }}>{meta}</Text>
      </View>
      {/* One action only: show it as it is, nothing to hide behind ···. */}
      {menu.length === 1 &&
        menu.map(([icon, label, go]) => {
          const color = label === "가고 싶은 곳에서 빼기" ? ui.danger : ui.ink;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label === "가고 싶은 곳에서 빼기" ? `${placeText(info.name)} 가고 싶은 곳에서 빼기` : label}
              onPress={go}
              style={[ps.big, { flex: 0, alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 14, marginBottom: 20 }]}
            >
              <Ionicons name={icon} size={18} color={color} />
              <Text style={[ps.bigText, { color }]}>{label}</Text>
            </Pressable>
          );
        })}
      {!!removeMessage && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, fontSize: 16, lineHeight: 22, marginBottom: 16 }}>
          {removeMessage}
        </Text>
      )}
      {justSaved && <Action title="가고 싶은 곳 보기 →" tone="link" onPress={list} />}
      {!!info.description && !imported && (
        <Text style={{ fontSize: 16, lineHeight: 24, color: ui.ink, marginBottom: 16 }}>{info.description}</Text>
      )}
      {!!visits.length && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>일정</Text>
          <PlaceVisits
            trip={trip}
            visits={visits}
            onOpen={(date) => router.dismissTo({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date } })}
            onMove={(date, id) => { setMessage(""); setMoveFor({ date, id }); }}
            onMore={confirmed && !stop ? () => { setMessage(""); setMoreOpen(true); } : undefined}
          />
        </View>
      )}
      {!!savedNote && memo}
      {confirmed && (
        <View style={ps.section}>
          {/* Hours come first: they decide whether to go. */}
          <InfoRow icon="time-outline" label="영업시간">
            <PlaceHoursBlock target={photoTarget(info, confirmed)} name={placeText(info.name)} date={hereDay?.date} />
            <Pressable accessibilityRole="link" accessibilityLabel={`${placeText(info.name)} 구글 지도에서 보기`} onPress={openMap} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>구글 지도에서 보기</Text>
            </Pressable>
          </InfoRow>
          <InfoRow icon="location-outline" label="주소">
            <Text selectable style={ps.value}>{info.query}</Text>
          </InfoRow>
          {kindRow}
          <PlaceMap name={placeText(info.name)} query={info.query} onPress={openMap} />
        </View>
      )}
      {!savedNote && memo}
      {!confirmed && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>주소 확인</Text>
          {editor}
          {!!nextPlace && (
            <Action title="나중에 하고 다음 장소 보기 ›" tone="link" onPress={() => {
              // A memo typed here is kept even though the address is left for later.
              if (note.trim() !== (savedNote || suggestedNote()).trim()) setPlaceNote(tripId, placeId, note);
              openPlace(nextPlace.id);
            }} />
          )}
        </View>
      )}
      {!confirmed && saved && <View style={ps.section}>{kindRow}</View>}
      {!addressOpen && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>여기서 살 것</Text>
          <PlaceShopping placeName={info.name} tripId={tripId} />
        </View>
      )}
      {!!sources.length && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>
            {stop && stopPosts.kind === "named" ? "이 이름이 나온 게시물" : "찾은 곳"} · {sources.length}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {sources.map((post) => (
              <Pressable
                key={post.id}
                accessibilityRole="link"
                onPress={() => {
                  const url = postLink(post);
                  if (url)
                    Linking.openURL(url).catch(() =>
                      setMessage("원본 링크를 열지 못했어요."),
                    );
                  // Captures without a link open their saved screenshots instead.
                  else if (post.capture)
                    router.push({
                      pathname: "/trip/[tripId]/inspiration/[postId]",
                      params: { tripId, postId: post.id },
                    });
                }}
                style={ps.source}
              >
                <Text style={{ fontSize: 16, fontWeight: "700", color: ui.ink }}>{platformLabel(platformOf(post))}</Text>
                <Text numberOfLines={1} style={{ fontSize: 16, color: ui.muted, maxWidth: 180 }}>
                  {post.name}
                  {postLink(post) ? " ↗" : ""}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      {!!stop && !sources.length && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>찾은 곳</Text>
          <Text style={{ fontSize: 16, lineHeight: 24, color: ui.muted }}>일정에 바로 넣은 곳이라 연결된 SNS 게시물이 없어요.</Text>
        </View>
      )}
      {imported && trip.days.some((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === placeId && e.visitedOn)) && (
        <View style={ps.section}>
          <Text style={ps.sectionTitle}>다시 가기</Text>
          <RevisitButton trip={trip} placeId={placeId} name={info.name} />
        </View>
      )}
      <Sheet visible={listOpen} title={`주소 확인 ${progress.done} / ${progress.total}`} onClose={() => setListOpen(false)}>
        <AddressRows
          places={progress.places}
          current={placeId}
          onPress={(id) => {
            setListOpen(false);
            if (id !== placeId) openPlace(id);
          }}
        />
      </Sheet>
      <Sheet visible={kindOpen} title="종류" onClose={() => setKindOpen(false)}>
        <KindPicker kinds={shownKinds} picked={!!kindsPicked} onPick={(next) => kinds.pick(placeText(info.name), next)} />
        {!!kinds.error && <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger }}>{kinds.error}</Text>}
      </Sheet>
      <Sheet visible={menuOpen} title={placeText(info.name)} onClose={() => setMenuOpen(false)}>
        {menu.map(([icon, label, go]) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label === "가고 싶은 곳에서 빼기" ? `${placeText(info.name)} 가고 싶은 곳에서 빼기` : label}
            onPress={() => {
              setMenuOpen(false);
              go();
            }}
            style={ps.menuRow}
          >
            <Ionicons name={icon} size={20} color={label === "가고 싶은 곳에서 빼기" ? ui.danger : ui.ink} />
            <Text style={{ fontSize: 16, color: label === "가고 싶은 곳에서 빼기" ? ui.danger : ui.ink, flex: 1 }}>{label}</Text>
          </Pressable>
        ))}
      </Sheet>
      <Sheet
        visible={addressOpen && confirmed}
        title="주소 수정"
        onClose={() => setAddressOpen(false)}
      >
        {editor}
      </Sheet>
      <Sheet visible={moreOpen} title="다른 날에 한 번 더 가기" onClose={() => setMoreOpen(false)}>
        <MoreDays trip={trip} placeId={placeId} city={city} onAdd={addDays} />
      </Sheet>
      <Sheet visible={!!moveFor} title="날짜 변경" onClose={() => setMoveFor(null)}>
        {!!moveFor && (
          <MoveDay
            key={moveFor.id}
            trip={trip}
            date={moveFor.date}
            entryId={moveFor.id}
            target={photoTarget(info, confirmed)}
            onMove={(days, movedNote, to) => {
              const r = applyChatDays(tripId, days, editSnapshot(trip));
              if (!r.ok) return r.message;
              editHaptic();
              setMoveFor(null);
              // Back on the schedule, at the new day, with what moved and 되돌리기.
              router.dismissTo({ pathname: "/trip/[tripId]/itinerary", params: { tripId, date: to, movedNote } });
              return "";
            }}
          />
        )}
      </Sheet>
      <Sheet
        visible={addOpen && confirmed}
        title="언제 방문할까요?"
        onClose={() => setAddOpen(false)}
      >
        <P>저장한 장소는 그대로 두고, 방문 시점만 선택해요.</P>
        {(
          [
            {
              id: "ai",
              label: "아직 미정 · AI가 배치",
              description: "방문 날짜와 시간은 AI가 자동으로 정해요",
            },
            {
              id: "fixed",
              label: "날짜와 시간이 정해졌어요",
              description: "예약한 시간에 직접 추가해요",
            },
          ] as const
        ).map((option) => (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: timing === option.id }}
            onPress={() => {
              setTiming(option.id);
              setMessage("");
            }}
            style={{
              minHeight: 76,
              paddingVertical: 14,
              borderBottomWidth: 1,
              borderColor: ui.line,
              flexDirection: "row",
              gap: 12,
              alignItems: "center",
            }}
          >
            <Text
              style={{
                fontSize: 19,
                color: timing === option.id ? ui.blue : ui.muted,
              }}
            >
              {timing === option.id ? "●" : "○"}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>
                {option.label}
              </Text>
              <Text
                style={{
                  fontSize: 16,
                  lineHeight: 22,
                  color: ui.muted,
                  marginTop: 4,
                }}
              >
                {option.description}
              </Text>
            </View>
          </Pressable>
        ))}
        {timing === "ai" ? (
          <View style={{ marginTop: 20 }}>
            <P>
              주소가 확인된 가고 싶은 곳을 모아 AI 계획에서 제안받아요. 지금은
              일정에 추가하지 않아요.
            </P>
            <Action
              title="모은 장소로 AI 일정 만들기 →"
              tone="primary"
              onPress={() => {
                if (!saved) {
                  const r = saveCandidate(tripId, placeId);
                  if (!r.ok) {
                    setMessage(r.message);
                    return;
                  }
                }
                setAddOpen(false);
                router.push({
                  pathname: "/trip/[tripId]/plan",
                  params: { tripId },
                });
              }}
            />
            <Action
              title="저장한 장소 보기"
              tone="link"
              onPress={() => {
                setAddOpen(false);
                list();
              }}
            />
          </View>
        ) : trip.days.length ? (
          <View style={{ marginTop: 20 }}>
            <FlatList
              data={trip.days}
              keyExtractor={(d) => d.date}
              horizontal
              style={{ flexGrow: 0, flexShrink: 0 }}
              contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
              renderItem={({ item: d }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={dateLabel(d.date)}
                  accessibilityState={{ selected: selected === d.date }}
                  onPress={() => {
                    setDate(d.date);
                    setMessage("");
                  }}
                  style={[
                    s.chip,
                    {
                      backgroundColor: selected === d.date ? ui.lemon : ui.subtle,
                      borderWidth: 1,
                      borderColor: selected === d.date ? ui.ink : ui.subtle,
                    },
                  ]}
                >
                  <Text
                    style={{ color: ui.ink, fontWeight: selected === d.date ? "700" : "400" }}
                  >
                    {dateLabel(d.date)}
                  </Text>
                </Pressable>
              )}
            />
            <TimeFields
              items={[
                {
                  label: "방문 시간",
                  value: visitTime,
                  onChange: (v) => {
                    setTime(v);
                    setTimeEdited(true);
                    setMessage("");
                  },
                  quick: COMMON_TIMES,
                },
              ]}
            />
            <P>
              {selected ? dateLabel(selected) : "날짜 미정"} ·{" "}
              {visitTime || "방문 시간을 골라 주세요"}
            </P>
            {!!message && (
              <Text
                accessibilityRole="alert"
                style={{
                  color: ui.danger,
                  backgroundColor: ui.dangerSoft,
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                {message}
              </Text>
            )}
            <Action
              title="이 날짜와 시간에 일정 추가"
              tone="primary"
              onPress={add}
            />
          </View>
        ) : (
          <View style={{ marginTop: 20 }}>
            <P>먼저 여행 날짜를 정해 주세요.</P>
            <Action
              title="여행 날짜 정하기"
              onPress={() => {
                setAddOpen(false);
                router.push({
                  pathname: "/trip/[tripId]/edit",
                  params: { tripId },
                });
              }}
            />
          </View>
        )}
      </Sheet>
    </Page>
  );
}

function InfoRow({
  icon,
  label,
  accessibilityLabel,
  onPress,
  children,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <Ionicons name={icon} size={20} color={ui.ink} style={{ marginTop: 2 }} />
      <Text style={{ width: 68, fontSize: 16, lineHeight: 24, color: ui.muted }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {!!onPress && <Ionicons name="chevron-forward" size={18} color={ui.muted} style={{ marginTop: 3 }} />}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={ps.infoRow}>
      {body}
    </Pressable>
  ) : (
    <View style={ps.infoRow}>{body}</View>
  );
}
function BarButton({
  icon,
  title,
  label,
  primary = false,
  checked,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  label?: string;
  primary?: boolean;
  checked?: boolean;
  onPress: () => void;
}) {
  const color = primary ? "#fff" : ui.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label || title}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
      style={[ps.big, primary && ps.primary, !!checked && { backgroundColor: ui.subtle }]}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[ps.bigText, { color }]}>{title}</Text>
    </Pressable>
  );
}
const ps = StyleSheet.create({
  big: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
  },
  more: { width: 44, height: 44, marginTop: -4, marginRight: -8, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, minHeight: 44, paddingVertical: 10 },
  value: { fontSize: 16, lineHeight: 24, color: ui.ink },
  primary: { backgroundColor: ui.ink, borderColor: ui.ink },
  bigText: { fontSize: 16, fontWeight: "700", color: ui.ink },
  section: { paddingVertical: 18, borderTopWidth: 1, borderColor: ui.line },
  sectionTitle: { fontSize: 20, fontWeight: "800", color: ui.ink, marginBottom: 10 },
  source: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: ui.subtle, gap: 2 },
  picked: { padding: 16, borderRadius: 14, borderWidth: 1.5, borderColor: ui.ink, backgroundColor: ui.lemon, marginBottom: 18 },
  notice: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: ui.subtle, marginBottom: 14 },
  menuRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderColor: ui.line },
});
