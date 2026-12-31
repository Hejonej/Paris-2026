import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Day, Entry, Trip } from "./data";
import { citiesOn, cityName, searchCities } from "./segments";
import { inChina } from "./chinaMaps";
import { AmapFind } from "./amapFind";
import { openMap } from "./openMap";
import { mapSearchUrl } from "./routing";
import { inferActivity } from "./activities";
import { addQuickEntry } from "./itineraryChat";
import { type WhenPick, defaultWhen, insertStop } from "./moveDay";
import { findOnGoogle } from "./placeSearch";
import type { GoogleMatch } from "./matching";
import { placeText } from "./placeText";
import { datesText, searchSaved } from "./savedSearch";
import type { SavedHit } from "./savedSearch";
import { Action, Field, Label } from "./ui";
import { useGoodSpots } from "./goodSpotUI";
import { hoursTarget } from "./placeHoursStore";
import { WhenPicker } from "./whenPicker";
import { ui } from "./theme";

const SAVED_SHOWN = 5;
/** What was tapped: a saved place, a Google result, or a saved place with the address just found for it. */
type Picked = { name: string; address: string; saved?: SavedHit; google?: GoogleMatch };

/**
 * Add a place straight into the day. One box searches the places already saved (Korean or English,
 * at once, on the phone) and Google; a name alone is fine too.
 */
export function QuickAdd({
  trip,
  day,
  onSave,
  onMissed,
}: {
  trip: Trip;
  day: Day;
  /** `confirm`: the saved place had no address yet and this is the one the traveler picked for it. */
  onSave: (days: Day[], confirm?: { placeId: string; match: GoogleMatch }) => string;
  /** Today and past days: write the place down as 못 간 곳 instead. `placed` is the day with it in its spot. */
  onMissed?: (placed: Day, entryId: string) => string;
}) {
  const cities = searchCities(trip, day.date);
  const [query, setQuery] = useState("");
  // On a travel day the traveler ends up in the arrival city, so that one is searched first.
  const [city, setCity] = useState(() => citiesOn(trip, day.date).at(-1)?.city || trip.city);
  const [picked, setPicked] = useState<Picked>();
  // A saved place without an address: the next Google result tapped becomes its address.
  const [linking, setLinking] = useState<SavedHit>();
  const [all, setAll] = useState(false);
  const [google, setGoogle] = useState<{ query: string; city: string; rows: GoogleMatch[] }>();
  const [busy, setBusy] = useState(false);
  const [searchNote, setSearchNote] = useState("");
  const [pick, setPick] = useState<WhenPick>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const request = useRef(0);
  const q = query.trim();
  const found = google && google.query === q && google.city === city ? google.rows : undefined;
  const here = [{ city, country: cities.find((c) => c.city === city)?.country || (city === trip.city ? trip.country : undefined) }];
  const china = inChina("", here);
  const saved = linking || picked ? [] : searchSaved(trip, q, city, found?.map((r) => r.googlePlaceId));
  const savedIds = new Set(saved.map((h) => ("googlePlaceId" in h.place && h.place.googlePlaceId) || ""));
  const fresh = found?.filter((r) => !savedIds.has(r.googlePlaceId)) || [];

  useEffect(() => () => void request.current++, []);
  // Nothing saved by that name: look on Google without being asked, once typing pauses.
  const auto = !china && !picked && !linking && q.length >= 2 && !saved.length && !found && !busy && !searchNote;
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => void search(q, city), 700);
    return () => clearTimeout(t);
  }, [auto, q, city]);

  function reset(next = "") {
    request.current++;
    setBusy(false);
    setQuery(next);
    setPicked(undefined);
    setAll(false);
    setSearchNote("");
    setError("");
  }
  async function search(text: string, where: string) {
    if (inChina("", [{ city: where, country: cities.find((c) => c.city === where)?.country }])) return;
    const token = ++request.current;
    setBusy(true);
    setSearchNote("");
    try {
      const country = cities.find((c) => c.city === where)?.country || trip.country || "";
      const rows = await findOnGoogle(where, country, text);
      if (token !== request.current) return;
      setGoogle({ query: text, city: where, rows });
      if (!rows.length) setSearchNote("구글에서 찾지 못했어요. 이름이나 도시를 바꿔 보세요.");
    } catch (e) {
      if (token === request.current)
        setSearchNote(e && typeof (e as Error).message === "string" ? (e as Error).message : "장소를 검색하지 못했어요.");
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  function pickSaved(hit: SavedHit) {
    const name = placeText(hit.place.name);
    if (!hit.confirmed) {
      reset(name);
      setLinking(hit);
      void search(name, hit.city || city);
      if (hit.city) setCity(hit.city);
      return;
    }
    Keyboard?.dismiss();
    setPicked({ name, address: ("address" in hit.place && hit.place.address) || hit.place.query, saved: hit });
    setError("");
  }
  function pickGoogle(match: GoogleMatch) {
    Keyboard?.dismiss();
    setPicked({ name: match.name, address: match.address, google: match, saved: linking });
    setError("");
  }
  function save(missed = false) {
    const place = picked?.saved?.place;
    const r = addQuickEntry(trip, day.date, {
      name: picked?.name || q,
      time: "12:00",
      address: picked?.google ? picked.google.query || picked.google.address : place?.query,
      note,
      ...(place ? { place: { id: place.id, category: place.category, description: place.description } } : {}),
    });
    if (r.error) return setError(r.error);
    const added = r.days.find((d) => d.date === day.date)!.items.find((e) => !day.items.some((x) => x.id === e.id))!;
    const days = insertStop(trip, day.date, added, when);
    if (!days) return setError("이 자리에는 넣지 못했어요. 다른 때를 골라 주세요.");
    if (missed) return setError(onMissed?.(days.find((d) => d.date === day.date)!, added.id) || "");
    const message = onSave(days, place && picked?.google ? { placeId: place.id, match: picked.google } : undefined);
    if (message) setError(message);
  }
  const name = picked?.name || q;
  // Meals are offered once the place picked is somewhere to eat.
  const address = picked?.google ? picked.google.query || picked.google.address : picked?.saved?.place.query || "";
  const savedGoogleId = picked?.saved && "googlePlaceId" in picked.saved.place ? picked.saved.place.googlePlaceId : undefined;
  const draft: Entry = {
    id: "new-stop",
    time: "12:00",
    name,
    tag: picked ? inferActivity(picked.name, picked.saved?.place.category) : "other",
    ...(picked?.saved ? { placeId: picked.saved.place.id } : {}),
    ...(picked ? { location: { label: name, query: address, description: "" } } : {}),
  };
  const { spots } = useGoodSpots(trip, picked ? draft : undefined, {
    date: day.date,
    category: picked?.saved?.place.category,
    target: picked
      ? hoursTarget({ name: picked.name, query: address, address: picked.address, googlePlaceId: picked.google?.googlePlaceId || savedGoogleId })
      : undefined,
  });
  // Until the traveler picks a time of day, the place goes where it fits this day best.
  const good = spots[0];
  const when = pick || (good ? { when: good.when, after: good.spot.after } : { when: defaultWhen(trip, day.date) });

  return (
    <View>
      {picked ? (
        <View style={qs.picked}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={qs.name}>{picked.name}</Text>
            <Text style={qs.detail}>{picked.address}</Text>
            {!!picked.saved?.dates.length && (
              <Text style={qs.detail}>{picked.saved.dates.includes(day.date) ? "이날 일정에 있어요. 한 번 더 넣을 수 있어요." : `이미 일정에 있음 · ${datesText(picked.saved.dates)}`}</Text>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="다른 장소 고르기"
            hitSlop={8}
            onPress={() => setPicked(undefined)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>바꾸기</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ marginBottom: 16 }}>
          <Field
            accessibilityLabel="장소 검색어"
            placeholder="저장한 곳·새 장소 검색 (한글·영문)"
            value={query}
            onChangeText={(v) => {
              setLinking(undefined);
              reset(v);
            }}
            maxLength={120}
            returnKeyType="search"
            clearButtonMode="while-editing"
            onSubmitEditing={() => {
              if (q && !busy && !found && !china) void search(q, city);
            }}
            style={{ marginBottom: 0 }}
          />
          {!!linking && (
            <Text style={[qs.detail, { marginTop: 10 }]}>
              아직 주소를 확인하지 않은 곳이에요. 맞는 곳을 누르면 주소도 함께 저장돼요.
            </Text>
          )}
          {!!saved.length && (
            <View style={{ marginTop: 14 }}>
              <Text style={qs.head}>저장한 곳 {saved.length}</Text>
              {(all ? saved : saved.slice(0, SAVED_SHOWN)).map((hit) => (
                <Row
                  key={hit.place.id}
                  icon="bookmark"
                  label={`저장한 곳 선택: ${placeText(hit.place.name)}`}
                  name={placeText(hit.place.name)}
                  detail={[
                    hit.city ? cityName(hit.city) : "",
                    !hit.confirmed ? "주소 확인 필요" : hit.dates.length ? `일정에 있음 ${datesText(hit.dates)}` : "일정에 없음",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  onPress={() => pickSaved(hit)}
                />
              ))}
              {!all && saved.length > SAVED_SHOWN && (
                <Action title={`저장한 곳 ${saved.length - SAVED_SHOWN}곳 더 보기`} tone="link" onPress={() => setAll(true)} />
              )}
            </View>
          )}
          {!!q && (
            <View style={{ marginTop: 14 }}>
              <Text style={qs.head}>{china ? "고덕지도" : "구글 지도"}</Text>
              {cities.length > 1 && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8, marginBottom: 4 }}>
                  {cities.map((c) => {
                    const on = c.city === city;
                    return (
                      <Pressable
                        key={c.city}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${cityName(c.city)}에서 검색`}
                        onPress={() => {
                          if (on) return;
                          request.current++;
                          setBusy(false);
                          setSearchNote("");
                          setCity(c.city);
                          // Results were on screen for the other city: show this one's straight away.
                          if (found || busy || linking) void search(q, c.city);
                        }}
                        style={[qs.chip, on && { borderColor: ui.ink, backgroundColor: ui.lemon }]}
                      >
                        <Text style={{ fontSize: 16, fontWeight: on ? "700" : "500", color: ui.ink }}>{cityName(c.city)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {china ? <AmapFind query={q} here={here} onPick={pickGoogle} /> : <>
              {fresh.map((r) => (
                <Row
                  key={r.googlePlaceId}
                  icon="location-outline"
                  label={`구글 장소 선택: ${r.name}`}
                  name={r.name}
                  detail={r.address}
                  onPress={() => pickGoogle(r)}
                />
              ))}
              {!!found?.length && !fresh.length && <Text style={qs.detail}>찾은 곳이 모두 위 저장한 곳에 있어요.</Text>}
              {busy || auto ? (
                <Text style={[qs.detail, { paddingVertical: 10 }]}>구글에서 찾는 중…</Text>
              ) : (
                !found && !searchNote && (
                  <Pressable accessibilityRole="button" onPress={() => void search(q, city)} style={qs.row}>
                    <Ionicons name="search" size={20} color={ui.ink} />
                    <Text style={[qs.name, { flex: 1 }]}>구글에서 ‘{q}’ 찾기</Text>
                  </Pressable>
                )
              )}
              {!!searchNote && (
                <>
                  <Text accessibilityRole="alert" style={[qs.detail, { paddingTop: 10 }]}>{searchNote}</Text>
                  <Action
                    title="Google Maps에서 보기 ↗"
                    tone="link"
                    onPress={() =>
                      void openMap(mapSearchUrl(q, `${q}, ${cityName(city)}`, here)).catch(() => setSearchNote("지도를 열지 못했어요."))
                    }
                  />
                </>
              )}
              </>}
            </View>
          )}
        </View>
      )}
      <WhenPicker
        trip={trip}
        date={day.date}
        entry={draft}
        pick={when}
        good={good}
        label="하루 중 언제 갈까요?"
        onPick={(next) => {
          setPick(next);
          setError("");
        }}
      />
      <Label>한 줄 설명 · 선택</Label>
      <Field
        accessibilityLabel="한 줄 설명"
        value={note}
        onChangeText={setNote}
        maxLength={160}
        placeholder="예: 물, 간식 사기 · 친구 추천"
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
      />
      {!!error && (
        <Text accessibilityRole="alert" style={{ fontSize: 16, color: ui.danger, marginBottom: 8 }}>
          {error}
        </Text>
      )}
      <Action
        title={!name ? "추가" : picked ? `${name} 추가` : `‘${name}’ 이름만 추가`}
        disabled={!name}
        onPress={() => save()}
      />
      {!!onMissed && !!name && <Action title="못 간 곳으로 남기기" tone="secondary" onPress={() => save(true)} />}
    </View>
  );
}

function Row({
  icon,
  label,
  name,
  detail,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  name: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [qs.row, pressed && { backgroundColor: ui.subtle }]}
    >
      <Ionicons name={icon} size={20} color={ui.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={qs.name}>{name}</Text>
        <Text numberOfLines={2} style={qs.detail}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={ui.muted} />
    </Pressable>
  );
}
const qs = StyleSheet.create({
  head: { fontSize: 16, fontWeight: "800", color: ui.ink },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: ui.line },
  name: { fontSize: 17, lineHeight: 24, fontWeight: "600", color: ui.ink },
  detail: { fontSize: 16, lineHeight: 22, color: ui.muted, marginTop: 2 },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
  picked: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, marginBottom: 16, borderRadius: 14, borderWidth: 1.5, borderColor: ui.ink, backgroundColor: ui.lemon },
});
