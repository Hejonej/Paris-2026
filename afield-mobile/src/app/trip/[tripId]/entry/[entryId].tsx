import { journeyStop } from "../../../../journey";
import { whenLabel } from "../../../../timeOfDay";
import React, { useState } from "react";
import { useRouter } from "expo-router";
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Page, H, P, Label, Field, Action, s } from "../../../../ui";
import { useTripParams } from "../../../../route";
import { useTrips } from "../../../../store";
import { PICKED_FROM_POST, places, tripPlaces } from "../../../../data";
import { entryLocation, locationUrl } from "../../../../routing";
import { inChina } from "../../../../chinaMaps";
import { openMap } from "../../../../openMap";
import { ui } from "../../../../theme";
import { PlaceSearch } from "../../../../placeSearch";
import { citiesOn, cityName, searchCities } from "../../../../segments";
import { multiCity, placeCity } from "../../../../tripCity";
import { entryCity } from "../../../../entryPlace";
export default function EntryPlace() {
  const { tripId, entryId, date } = useTripParams();
  const router = useRouter();
  const { trips, bindLocation } = useTrips();
  const trip = trips.find((t) => t.id === tripId);
  const entry = trip?.days
    .find((d) => d.date === date)
    ?.items.find((e) => e.id === entryId);
  const day = trip?.days.find((d) => d.date === date);
  const here = trip && citiesOn(trip, date);
  const index = day?.items.findIndex((e) => e.id === entryId) ?? -1;
  const stop =
    trip && day && index >= 0 ? journeyStop(trip, day, index) : undefined;
  const location = stop?.location;
  const available = tripPlaces(trip).filter((p) =>
    "matchStatus" in p
      ? p.matchStatus === "confirmed"
      : !!trip &&
        (trip.city.toLowerCase().includes("paris") ||
          trip.city.includes("파리")),
  );
  const [label, setLabel] = useState(location?.label || "");
  const [query, setQuery] = useState(location?.query || "");
  const [description, setDescription] = useState(entry?.note || location?.description || "");
  const [placeId, setPlaceId] = useState(location?.placeId);
  const [error, setError] = useState("");
  // Search and the list start in this stop's city; tapping another city moves both.
  const [cityPick, setCityPick] = useState("");
  const [allCities, setAllCities] = useState(false);
  const city = cityPick || (trip ? entryCity(trip, date, entry) : "");
  const nearby = available.filter((p) => {
    const at = trip && multiCity(trip) ? placeCity(trip, p) : "";
    return !at || at === city || p.id === placeId;
  });
  const shown = allCities ? available : nearby;
  if (!entry)
    return (
      <Page>
        <H>일정을 찾을 수 없어요</H>
      </Page>
    );
  function save() {
    const result = bindLocation(tripId, date, entryId, {
      label,
      query,
      description,
      placeId,
    });
    if (result.ok)
      router.replace({
        pathname: "/trip/[tripId]/itinerary",
        params: { tripId, date, updatedEntry: entryId },
      });
    else setError(result.message);
  }
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Page>
        <Label>
          {whenLabel(trip, date, entry)} · {entry.must ? "꼭 갈 곳" : "내 일정"}
        </Label>
        <H>{entry.name}</H>
        <P>
          {entryLocation(entry)
            ? "연결한 장소나 설명을 바꿀 수 있어요. 일정 이름과 시간, MUST는 유지돼요."
            : stop?.suggestion
              ? "산책을 시작할 위치를 추천해 미리 채웠어요. 그대로 저장하거나 원하는 시작점으로 바꿔 주세요."
              : "방문할 곳이 아직 비어 있는 일정이에요. 이름만 정해 둔 활동에 실제 장소를 연결하면 길을 찾을 수 있어요. 앞에 추천 산책이 있으면 선택한 장소에 맞춰 시작점도 다시 제안해요. 일정 이름과 시간, MUST는 유지돼요."}
        </P>
        {stop?.suggestion && (
          <View
            style={{
              padding: 14,
              backgroundColor: "#F1F1F1",
              borderRadius: 12,
              marginBottom: 18,
            }}
          >
            <Label>추천 시작점</Label>
            <Text style={s.title}>{stop.location?.label}</Text>
            <P>{stop.suggestion.reason}</P>
            <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
              추천 위치를 미리 채웠어요. 그대로 저장하거나 다른 시작점으로 바꿀
              수 있어요.
            </Text>
          </View>
        )}
        {!!trip && (
          <View style={{ marginBottom: 6 }}>
            <Label>지도에서 검색</Label>
            <PlaceSearch
              city={trip.city}
              country={trip.country}
              choices={searchCities(trip)}
              startCity={city}
              onCity={(c) => { setCityPick(c); setAllCities(false); }}
              name={entry.name}
              onSelect={(r) => {
                setLabel(r.name);
                setQuery(r.address);
                setPlaceId(undefined);
              }}
            />
          </View>
        )}
        {!!available.length && (
          <View style={{ marginBottom: 18 }}>
            <Label>{shown.length < available.length ? `${cityName(city)}에 저장한 장소에서 선택` : "저장한 장소에서 선택"}</Label>
            {shown.map((p) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: placeId === p.id }}
                key={p.id}
                onPress={() => {
                  setLabel(p.name);
                  setQuery(p.query);
                  setDescription(p.description === PICKED_FROM_POST ? entry.note || "" : p.description.slice(0, 160));
                  setPlaceId(p.id);
                }}
                style={{
                  paddingVertical: 14,
                  borderBottomWidth: 1,
                  borderColor: ui.line,
                }}
              >
                <Text style={s.title}>
                  {placeId === p.id ? "✓ " : ""}
                  {p.name}
                </Text>
              </Pressable>
            ))}
            {shown.length < available.length && (
              <Action title={`다른 도시 장소 ${available.length - shown.length}곳도 보기`} tone="link" onPress={() => setAllCities(true)} />
            )}
          </View>
        )}
        <Label>장소 이름</Label>
        <Field
          accessibilityLabel="장소 이름"
          value={label}
          maxLength={80}
          onChangeText={(v) => {
            setLabel(v);
            setPlaceId(undefined);
          }}
          placeholder="예: 산책을 시작할 광장"
        />
        <Label>주소</Label>
        <Field
          accessibilityLabel="지도 검색어"
          value={query}
          maxLength={300}
          onChangeText={(v) => {
            setQuery(v);
            setPlaceId(undefined);
          }}
          placeholder="장소 이름, 도로명, 도시를 구체적으로 입력"
        />
        <Action
          title={`${inChina(query, here) ? "고덕지도" : "Google Maps"}에서 위치 보기 ↗`}
          tone="link"
          disabled={!query.trim()}
          onPress={() =>
            openMap(locationUrl({ label, query, description }, here)).catch(
              () => setError("지도를 열지 못했어요. 다시 시도해 주세요."),
            )
          }
        />
        <View style={{ marginTop: 18 }}>
          <Label>한 줄 설명 · 선택</Label>
          <Field
            accessibilityLabel="장소 설명"
            value={description}
            onChangeText={setDescription}
            maxLength={160}
            multiline
            placeholder="이 장소에서 하고 싶은 일"
          />
        </View>
        {!!error && (
          <Text
            accessibilityRole="alert"
            style={{ color: "#A23C2B", marginBottom: 12 }}
          >
            {error}
          </Text>
        )}
        <Action title="이 일정에 장소 연결" onPress={save} />
      </Page>
    </KeyboardAvoidingView>
  );
}
