import React, { useLayoutEffect, useMemo, useState } from "react";
import { placeCity } from "../tripCity";
import { View, Text, Pressable, Linking, FlatList, ScrollView } from "react-native";
import { useNavigation, useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Action, Field } from "../ui";
import { ui } from "../theme";
import { useTrips } from "../store";
import { useInbox } from "../inboxStore";
import { Chip } from "../inboxUI";
import { Sheet } from "../sheet";
import { routeValue } from "../route";
import { dateLabel, tripState } from "../data";
import type { Trip } from "../data";
import { cityName, tripCities } from "../segments";
import { datesText } from "../savedSearch";
import { PlaceSearch } from "../placeSearch";
import type { GoogleMatch } from "../matching";
import { buildBook, chapterLabel, chapterSections, findEntries, guessChapters, kindsInOrder } from "../placeBook";
import type { BookEntry, ChapterId } from "../placeBook";
import { usePlaceBookOverrides } from "../placeBookStore";
import { KindChips, PlaceRowBody } from "../placeRow";
import { PhotoSource, usePhotoList } from "../placePhotoUI";
import { photoTarget } from "../placePhotos";
import { KindPicker } from "../kindPicker";
import { placeText } from "../placeText";

// 저장한 곳: everything saved in every trip and 내 보관함, in one list. City on top, then 종류;
// each place shows once and looks the same as in 가고 싶은 곳 (decided 12-22).
export default function SavedPlaces() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ trip?: string }>();
  const store = useTrips();
  const inbox = useInbox();
  const { overrides, pick, error } = usePlaceBookOverrides();
  const live = store.trips.filter((t) => !t.deletedAt);
  const initialScope = routeValue(params.trip);
  const [scope, setScope] = useState(
    initialScope && live.some((t) => t.id === initialScope) ? initialScope : "all",
  );
  const [kind, setKind] = useState<ChapterId | "">("");
  const [city, setCity] = useState("");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  // A place kept only in 내 보관함 has no trip page: its actions open here.
  const [openKey, setOpenKey] = useState("");
  // The big title is on the page; once it scrolls away the top bar takes over.
  const [scrolled, setScrolled] = useState(false);
  useLayoutEffect(() => {
    navigation.setOptions({ title: scrolled ? "내 보관함" : "" });
  }, [scrolled, navigation]);

  const entries = useMemo(
    () => buildBook(store.trips, inbox.state, overrides, scope),
    [store.trips, inbox.state, overrides, scope],
  );
  // Which city each place is in (시드니 · 멜버른 …): its home trip's city named by its address,
  // else its own area. Lets a multi-city trip's places be told apart and filtered.
  const cityByKey = useMemo(() => {
    const cityOf = (e: BookEntry) => {
      for (const h of e.homes) {
        const t = store.trips.find((x) => x.id === h.tripId);
        const c = t ? placeCity(t, { area: e.area, address: e.address, note: e.note, city: e.city }) : "";
        if (c) return c;
      }
      return e.area || "";
    };
    return new Map(entries.map((e) => [e.key, cityOf(e)]));
  }, [entries, store.trips]);
  const cityOf = (e: BookEntry) => cityByKey.get(e.key) || "";
  const cities = [...new Set(entries.map(cityOf).filter(Boolean))];
  // A city or 종류 that no longer has places (another trip picked, last place moved) falls back to 전체.
  const cityOn = cities.includes(city) ? city : "";
  const inCity = cityOn ? entries.filter((e) => cityOf(e) === cityOn) : entries;
  const kinds = chapterSections(inCity, query).map((c) => ({ id: c.id, count: c.entries.length }));
  const kindOn = kinds.some((k) => k.id === kind) ? kind : "";
  const shown = findEntries(inCity, query).filter((e) => !kindOn || e.chapters.includes(kindOn));
  const scopes = [
    { id: "all", label: "모든 여행" },
    ...live.filter((t) => t.candidates.length).map((t) => ({ id: t.id, label: t.name })),
    ...(inbox.state.library.length ? [{ id: "library", label: "여행 미정" }] : []),
  ];
  // Trip names only tell places apart when more than one trip is in the list.
  const manyTrips = new Set(entries.flatMap((e) => e.homes.map((h) => h.tripId))).size > 1;
  // As in 가고 싶은 곳: Google photos only for places already on a schedule.
  const photoOf = (e: BookEntry) =>
    e.image || !e.homes.some((h) => h.scheduled.length) ? undefined : photoTarget(e, e.confirmed);
  const photoList = usePhotoList(photoOf);
  const opened = entries.find((e) => e.key === openKey);

  const openPlace = (e: BookEntry) => {
    const home = e.homes.find((h) => scope === "all" || h.tripId === scope) || e.homes[0];
    if (!home) return setOpenKey(e.key);
    router.push({ pathname: "/trip/[tripId]/place/[placeId]", params: { tripId: home.tripId, placeId: home.placeId } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <FlatList
        style={{ flex: 1, backgroundColor: ui.bg }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        scrollEventThrottle={16}
        onScroll={(event) => setScrolled(event.nativeEvent.contentOffset.y > 44)}
        data={shown}
        {...photoList}
        keyExtractor={(e) => e.key}
        ListHeaderComponent={
          <View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ flex: 1, fontSize: 28, lineHeight: 36, fontWeight: "700", color: ui.ink }}>내 보관함</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="장소 추가"
                hitSlop={4}
                onPress={() => {
                  setMessage("");
                  setAdding(true);
                }}
                style={{ height: 36, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderRadius: 18, backgroundColor: ui.ink, marginRight: 4 }}
              >
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>추가</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={searching ? "검색 닫기" : "저장한 곳 검색"}
                accessibilityState={{ expanded: searching }}
                onPress={() => {
                  if (searching) setQuery("");
                  setSearching(!searching);
                }}
                style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name={searching ? "close" : "search"} size={22} color={ui.ink} />
              </Pressable>
            </View>
            {scopes.length > 2 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 8 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
                {scopes.map((o) => (
                  <Chip key={o.id} label={o.label} selected={scope === o.id} onPress={() => setScope(o.id)} />
                ))}
              </ScrollView>
            )}
            {cities.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -20, marginTop: 6, borderBottomWidth: 1, borderColor: ui.line }}
                contentContainerStyle={{ paddingHorizontal: 20, gap: 20 }}
              >
                {[
                  { id: "", label: `전체 ${entries.length}` },
                  ...cities.map((c) => ({ id: c, label: `${cityName(c)} ${entries.filter((e) => cityOf(e) === c).length}` })),
                ].map((o) => (
                  <Pressable
                    key={o.id || "all-cities"}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: cityOn === o.id }}
                    onPress={() => setCity(o.id)}
                    style={{ minHeight: 44, justifyContent: "center", borderBottomWidth: 2, borderColor: cityOn === o.id ? ui.ink : "transparent" }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "600", color: cityOn === o.id ? ui.ink : ui.muted }}>{o.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            {searching && (
              <Field
                accessibilityLabel="저장한 곳 검색어"
                placeholder="이름·주소·메모로 찾기"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                autoFocus
                clearButtonMode="while-editing"
                style={{ marginTop: 14, marginBottom: 0 }}
              />
            )}
            {kinds.length > 1 && <KindChips kinds={kinds} value={kindOn} onChange={setKind} />}
            <PhotoSource />
            {!!error && (
              <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger, marginVertical: 8 }}>
                {error}
              </Text>
            )}
            {!!message && (
              <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, lineHeight: 22, color: ui.ink, marginVertical: 8 }}>
                {message}
              </Text>
            )}
            {!shown.length && (
              <Text style={{ fontSize: 16, color: ui.muted, lineHeight: 24, paddingVertical: 28 }}>
                {query ? "찾는 장소가 없어요." : "아직 저장한 장소가 없어요. 보관함이나 여행의 가고 싶은 곳에 저장하면 여기에 모여요."}
              </Text>
            )}
          </View>
        }
        renderItem={({ item: e }) => {
          const order = e.picked ? e.chapters : kindsInOrder(e.name, e.chapters);
          const dates = [...new Set(e.homes.flatMap((h) => h.scheduled))].sort();
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${placeText(e.name)} 열기`}
              onPress={() => openPlace(e)}
              style={({ pressed }) => ({
                flexDirection: "row",
                gap: 12,
                paddingVertical: 12,
                alignItems: "center",
                borderBottomWidth: 1,
                borderColor: ui.line,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <PlaceRowBody
                name={placeText(e.name)}
                note={e.note}
                image={e.image}
                photo={photoTarget(e, e.confirmed)}
                // While one 종류 is picked, its icon leads; the words still list all of them.
                kind={kindOn || order[0]}
                meta={[
                  order.map(chapterLabel).join(", "),
                  !cityOn && cityOf(e) ? cityName(cityOf(e)) : "",
                  manyTrips && scope === "all" ? [...new Set(e.homes.map((h) => h.tripName))].join(", ") : "",
                  e.library && !e.homes.length ? "여행 미정" : "",
                ]}
                status={dates.length ? `일정 ${datesText(dates)}` : e.confirmed ? undefined : "주소 확인 필요"}
                tone={dates.length ? "scheduled" : e.confirmed ? "plain" : "unconfirmed"}
              />
            </Pressable>
          );
        }}
      />
      <Sheet visible={adding} title={kindOn && kindOn !== "etc" ? `${chapterLabel(kindOn)}에 추가` : "장소 추가"} onClose={() => setAdding(false)}>
        <AddPlace
          chapter={kindOn === "etc" ? "" : kindOn}
          trips={live}
          scope={scope}
          onDone={(text, name) => {
            setMessage(text);
            if (kindOn && kindOn !== "etc") pick(name, [...new Set([kindOn, ...guessChapters({ name }).filter((x) => x !== "etc")])]);
            setAdding(false);
          }}
          add={(tripId, m, note) => {
            const r = store.addManualPlace(tripId, m.name, m.address, kindOn && kindOn !== "etc" ? chapterLabel(kindOn) : "");
            if (r.ok && note.trim() && r.placeIds?.[0]) store.setPlaceNote(tripId, r.placeIds[0], note.trim());
            return r;
          }}
        />
      </Sheet>
      <Sheet visible={!!opened} title={opened ? placeText(opened.name) : ""} onClose={() => setOpenKey("")}>
        {!!opened && (
          <>
            <Text style={{ fontSize: 17, fontWeight: "700", color: ui.ink, marginBottom: 10 }}>종류</Text>
            <KindPicker kinds={opened.chapters} picked={opened.picked} onPick={(next) => pick(opened.name, next)} />
            <View style={{ height: 16 }} />
            <Action
              title="보관함에서 여행에 연결"
              tone="primary"
              onPress={() => {
                setOpenKey("");
                router.push({ pathname: "/inbox", params: { tab: "library" } });
              }}
            />
            {!!opened.sourceUrl && <Action title="원본 보기" tone="secondary" onPress={() => void Linking.openURL(opened.sourceUrl!).catch(() => undefined)} />}
          </>
        )}
      </Sheet>
    </View>
  );
}

function defaultTrip(trips: Trip[], scope: string) {
  const inScope = trips.find((t) => t.id === scope);
  if (inScope) return inScope.id;
  return (
    trips.find((t) => tripState(t) === "여행 중") ||
    trips.filter((t) => tripState(t) === "준비 중").sort((a, b) => a.start.localeCompare(b.start))[0] ||
    trips[0]
  )?.id || "";
}

function AddPlace({
  chapter,
  trips,
  scope,
  add,
  onDone,
}: {
  /** "" = any 종류; it is then guessed from the name. */
  chapter: ChapterId | "";
  trips: Trip[];
  scope: string;
  add: (tripId: string, match: { name: string; address: string }, note: string) => { ok: boolean; message: string };
  onDone: (message: string, savedName: string) => void;
}) {
  const [tripId, setTripId] = useState(() => defaultTrip(trips, scope));
  const trip = trips.find((t) => t.id === tripId);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<GoogleMatch>();
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  if (!trips.length)
    return <Text style={{ fontSize: 16, color: ui.muted, marginTop: 10 }}>먼저 여행을 만들어 주세요. 장소는 여행의 가고 싶은 곳에 저장돼요.</Text>;
  const cities = trip ? tripCities(trip) : [];
  const finalAddress = picked?.address || address.trim();
  const finalName = (picked?.name || name).trim();
  return (
    <View>
      {trips.length > 1 && (
        <>
          <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 6 }}>어느 여행에 저장할까요?</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {trips.map((t) => (
              <Chip key={t.id} label={t.name} selected={t.id === tripId} onPress={() => setTripId(t.id)} />
            ))}
          </View>
        </>
      )}
      {trip && (
        <PlaceSearch
          key={trip.id}
          city={cities[0]?.city || trip.city}
          country={cities[0]?.country || trip.country}
          choices={cities.length > 1 ? cities : undefined}
          name={name}
          onNameChange={(v) => {
            setName(v);
            setPicked(undefined);
          }}
          onSelect={(m) => {
            setPicked(m);
            setName(m.name);
          }}
        />
      )}
      {picked ? (
        <Text style={{ fontSize: 16, color: ui.ink, marginBottom: 8 }}>
          {picked.name} · {picked.address}
        </Text>
      ) : (
        <Field
          accessibilityLabel="주소 직접 입력"
          placeholder="검색이 안 되면 확인한 주소 붙여넣기"
          value={address}
          onChangeText={setAddress}
          maxLength={300}
        />
      )}
      <Field
        accessibilityLabel="메모"
        placeholder="메모 (예: 크루아상 꼭, 월요일 휴무)"
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
        style={{ minHeight: 44 }}
      />
      {!!problem && <Text accessibilityRole="alert" style={{ fontSize: 16, lineHeight: 22, color: ui.danger }}>{problem}</Text>}
      <Action
        title={chapter ? `${chapterLabel(chapter)}에 저장` : "저장"}
        tone="primary"
        disabled={!tripId || finalName.length < 2 || !finalAddress}
        onPress={() => {
          const r = add(tripId, { name: finalName, address: finalAddress }, note);
          // Stay on this form when it could not be saved, with the reason next to the button.
          if (!r.ok) return setProblem(r.message);
          onDone(`‘${finalName}’을 ${trip?.name || "여행"}의 가고 싶은 곳에 저장했어요.`, finalName);
        }}
      />
    </View>
  );
}
