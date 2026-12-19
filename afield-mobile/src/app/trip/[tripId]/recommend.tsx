import React, { useState } from "react";
import { Text, Pressable, Image, View, Linking, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { Page, H, P, Label, Field, Action, s } from "../../../ui";
import { places, tripPlaces, dateLabel } from "../../../data";
import { imageSource } from "../../../images";
import { useTrips } from "../../../store";
import { useTripParams } from "../../../route";
import { ui } from "../../../theme";
import { PlaceSearch } from "../../../placeSearch";
import { citiesOn, cityName, searchCities } from "../../../segments";
import { placeCity } from "../../../tripCity";
import { localToday } from "../../../planner";
import { CHAPTERS } from "../../../placeBook";
import { Sheet } from "../../../sheet";
import { Ionicons } from "@expo/vector-icons";
export default function Recommend() {
  const { tripId, date, tab: startTab } = useTripParams();
  const router = useRouter();
  const store = useTrips();
  const trip = store.trips.find((t) => t.id === tripId);
  const [tab, setTab] = useState(startTab === "manual" ? "manual" : "saved");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [category, setCategory] = useState("관광");
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState(false);
  const [newKind, setNewKind] = useState("");
  // 분류 choices: the usual kinds, then any the traveler has used before (their own additions).
  const base = CHAPTERS.filter((c) => c.id !== "etc").map((c) => c.label);
  const own = [
    ...new Set(
      store.trips.flatMap((t) => (t.importedPlaces || []).filter((p) => p.id.startsWith("manual-")).map((p) => p.category.trim())),
    ),
  ].filter((k) => k && !base.includes(k));
  const kinds = [...base, ...own];
  const today = localToday();
  const todayCity =
    trip && trip.start <= today && today <= trip.end ? citiesOn(trip, today).at(-1)?.city : undefined;
  const addressCity = trip && address.trim() ? placeCity(trip, { address }) : "";
  const [error, setError] = useState("");
  const saved = tripPlaces(trip).filter((p) => trip?.candidates.includes(p.id));
  const paris = !!trip && /paris|파리/i.test(trip.city);
  const open = (placeId: string) =>
    router.push({
      pathname: "/trip/[tripId]/place/[placeId]",
      params: { tripId, placeId, ...(date ? { date, addToDay: "1" } : {}) },
    });
  const row = (p: (typeof places)[number]) => (
    <Pressable
      key={p.id}
      accessibilityRole="button"
      accessibilityLabel={`${p.name} 선택`}
      onPress={() => open(p.id)}
      style={{
        flexDirection: "row",
        gap: 14,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderColor: ui.line,
        minHeight: 64,
      }}
    >
      {!!p.image && (
        <Image
          source={imageSource(p.image)}
          style={{ width: 64, height: 76, borderRadius: 8 }}
        />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.title}>{p.name}</Text>
        <Text style={{ fontSize: 16, color: ui.muted, marginTop: 6 }}>
          {p.category} ·{" "}
          {"matchStatus" in p && p.matchStatus !== "confirmed"
            ? "주소 확인 필요"
            : "장소 열고 시간 확인"}
        </Text>
      </View>
      <Text style={{ fontSize: 22, color: ui.muted, alignSelf: "center" }}>
        ›
      </Text>
    </Pressable>
  );
  return (
    <Page>
      <Label>
        {trip?.city || "여행"} · {date ? dateLabel(date) : "장소 모으기"}
      </Label>
      <H>{date ? "이 날짜에 추가할 장소" : "장소 추가하기"}</H>
      <View
        style={{
          flexDirection: "row",
          borderBottomWidth: 1,
          borderColor: ui.line,
          marginBottom: 16,
        }}
      >
        {[
          { id: "saved", label: `저장한 장소 ${saved.length}` },
          { id: "manual", label: "직접 추가" },
          ...(paris ? [{ id: "example", label: "Paris 예시" }] : []),
        ].map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            onPress={() => setTab(t.id)}
            style={{
              flex: 1,
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              borderBottomWidth: 2,
              borderColor: tab === t.id ? ui.ink : "transparent",
            }}
          >
            <Text
              style={{
                fontSize: 16,
                color: ui.ink,
                fontWeight: tab === t.id ? "700" : "400",
              }}
            >
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {tab === "saved" && (
        <>
          {saved.map(row)}
          {!saved.length && (
            <>
              <Text style={s.title}>저장한 장소가 없어요</Text>
              <P>
                아래에서 장소를 직접 추가하거나 Instagram 게시물에서 골라
                주세요.
              </P>
            </>
          )}
          <Action
            title="장소 직접 추가하기"
            tone="secondary"
            onPress={() => setTab("manual")}
          />
          <Action
            title="게시물에서 장소 고르기"
            tone="link"
            onPress={() =>
              router.navigate({
                pathname: "/trip/[tripId]/candidates",
                params: {
                  tripId,
                  section: "inspiration",
                  returnTo: "itinerary",
                  date,
                },
              })
            }
          />
        </>
      )}
      {tab === "manual" && (
        <>
          {!!trip && (
            <PlaceSearch
              live
              startCity={todayCity}
              city={trip.city}
              country={trip.country}
              choices={searchCities(trip)}
              name={name}
              onNameChange={setName}
              onSelect={(r) => {
                setName(r.name);
                setAddress(r.address);
              }}
            />
          )}
          <Label>주소</Label>
          <Field
            accessibilityLabel="추가할 장소 주소"
            value={address}
            onChangeText={setAddress}
            maxLength={300}
            placeholder="검색 결과를 누르면 채워져요 · 직접 입력도 돼요"
            multiline
          />
          {!!addressCity && (
            <Text style={{ fontSize: 16, color: ui.muted, marginTop: -4, marginBottom: 12 }}>
              {`도시 · ${cityName(addressCity)} (주소로 정해져요)`}
            </Text>
          )}
          <Label>분류</Label>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`분류 ${category}, 바꾸기`}
            onPress={() => setPicking(true)}
            style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface, marginBottom: 16 }}
          >
            <Text style={{ flex: 1, fontSize: 16, color: ui.ink }}>{category}</Text>
            <Ionicons name="chevron-down" size={18} color={ui.muted} />
          </Pressable>
          <Sheet visible={picking} title="분류 고르기" onClose={() => setPicking(false)}>
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {kinds.map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: category === k }}
                  onPress={() => {
                    setCategory(k);
                    setPicking(false);
                  }}
                  style={{ flexDirection: "row", alignItems: "center", minHeight: 48, borderBottomWidth: 1, borderColor: ui.line }}
                >
                  <Text style={{ flex: 1, fontSize: 16, color: ui.ink, fontWeight: category === k ? "700" : "400" }}>{k}</Text>
                  {category === k && <Ionicons name="checkmark" size={20} color={ui.blue} />}
                </Pressable>
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 12 }}>
              <View style={{ flex: 1 }}>
                <Field
                  accessibilityLabel="새 분류 이름"
                  placeholder="＋ 새 분류 (예: 야경, 시장)"
                  value={newKind}
                  onChangeText={setNewKind}
                  maxLength={20}
                  style={{ marginBottom: 0 }}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="새 분류 추가"
                disabled={!newKind.trim()}
                onPress={() => {
                  setCategory(newKind.trim());
                  setNewKind("");
                  setPicking(false);
                }}
                style={{ minHeight: 48, paddingHorizontal: 16, borderRadius: 10, justifyContent: "center", backgroundColor: newKind.trim() ? ui.ink : ui.line }}
              >
                <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>추가</Text>
              </Pressable>
            </View>
          </Sheet>
          <Label>설명 · 선택</Label>
          <Field
            accessibilityLabel="장소 설명"
            value={note}
            onChangeText={setNote}
            maxLength={500}
            placeholder="예: 브런치는 주말만, 친구 추천, 2층 창가 자리"
            multiline
          />
          {!!error && (
            <Text
              accessibilityRole="alert"
              style={{ color: ui.danger, marginBottom: 12 }}
            >
              {error}
            </Text>
          )}
          <Action
            title="이 주소로 저장하고 계속"
            tone="primary"
            disabled={!name.trim() || !address.trim()}
            onPress={() => {
              const r = store.addManualPlace(tripId, name, address, category, note);
              if (!r.ok) setError(r.message);
              else if (r.placeIds?.[0]) open(r.placeIds[0]);
            }}
          />
        </>
      )}
      {tab === "example" && (
        <>
          <P>
            실시간 AI 추천이 아닌 Paris 예시 목록이에요. 다른 도시의 여행에는
            섞지 않아요.
          </P>
          {places.map(row)}
          <Label>사진은 분위기 참고용이에요.</Label>
        </>
      )}
    </Page>
  );
}
