import React, { useMemo, useState } from "react";
import { placeCity } from "../tripCity";
import { View, Text, Pressable, Linking } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Page, Action, Field } from "../ui";
import { ui } from "../theme";
import { useTrips } from "../store";
import { useInbox } from "../inboxStore";
import { Chip } from "../inboxUI";
import { routeValue } from "../route";
import { dateLabel, tripState } from "../data";
import type { Trip } from "../data";
import { cityName, tripCities } from "../segments";
import { PlaceSearch } from "../placeSearch";
import type { GoogleMatch } from "../matching";
import { CHAPTERS, buildBook, chapterLabel, chapterSections, guessChapters } from "../placeBook";
import type { BookEntry, ChapterId } from "../placeBook";
import { usePlaceBookOverrides } from "../placeBookStore";

// 저장한 곳 책: everything saved, by chapter (식사 · 빵 · 카페 · 쇼핑 · 관광 …), with memos.
export default function PlaceBook() {
  const router = useRouter();
  const params = useLocalSearchParams<{ trip?: string }>();
  const store = useTrips();
  const inbox = useInbox();
  const { overrides, pick, error } = usePlaceBookOverrides();
  const live = store.trips.filter((t) => !t.deletedAt);
  const initialScope = routeValue(params.trip);
  const [scope, setScope] = useState(
    initialScope && live.some((t) => t.id === initialScope) ? initialScope : "all",
  );
  const [chapter, setChapter] = useState<ChapterId | "">("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState("");
  const [editing, setEditing] = useState("");
  const [adding, setAdding] = useState<ChapterId | "">("");
  const [message, setMessage] = useState("");

  const entries = useMemo(
    () => buildBook(store.trips, inbox.state, overrides, scope),
    [store.trips, inbox.state, overrides, scope],
  );
  // Which city each place is in (시드니 · 멜버른 …): its home trip's city named by its address,
  // else its own area. Lets a multi-city trip's places be told apart and filtered.
  const cityOf = (e: BookEntry) => {
    for (const h of e.homes) {
      const t = live.find((x) => x.id === h.tripId);
      const c = t ? placeCity(t, { area: e.area, address: e.address, note: e.note, city: e.city }) : "";
      if (c) return c;
    }
    return e.area || "";
  };
  const cities = [...new Set(entries.map(cityOf).filter(Boolean))];
  const [city, setCity] = useState("");
  const inCity = city ? entries.filter((e) => cityOf(e) === city) : entries;
  const sections = chapterSections(inCity, query);
  const shown = chapter ? sections.filter((c) => c.id === chapter) : sections;
  const scopes = [
    { id: "all", label: "전체" },
    ...live.filter((t) => t.candidates.length).map((t) => ({ id: t.id, label: t.name })),
    ...(inbox.state.library.length ? [{ id: "library", label: "내 보관함" }] : []),
  ];

  const openPlace = (e: BookEntry) => {
    const home = e.homes.find((h) => scope === "all" || h.tripId === scope) || e.homes[0];
    if (home)
      router.push({ pathname: "/trip/[tripId]/place/[placeId]", params: { tripId: home.tripId, placeId: home.placeId } });
  };

  return (
    <Page resetKey={`${scope}:${chapter}`}>
      <Text style={{ fontSize: 16, color: ui.muted, lineHeight: 22, marginBottom: 10 }}>
        저장한 장소를 챕터별로 모았어요. 한 곳이 여러 챕터에 들어갈 수 있고, 장소를 눌러 챕터를 바꾸거나 일정에 넣을 수 있어요.
      </Text>
      {scopes.length > 2 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {scopes.map((o) => (
            <Chip
              key={o.id}
              label={o.label}
              selected={scope === o.id}
              onPress={() => {
                setScope(o.id);
                setOpen("");
                setAdding("");
              }}
            />
          ))}
        </View>
      )}
      {cities.length > 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {[{ id: "", label: `모든 도시 ${entries.length}` }, ...cities.map((c) => ({ id: c, label: `${cityName(c)} ${entries.filter((e) => cityOf(e) === c).length}` }))].map((o) => (
            <Chip
              key={o.id || "all-cities"}
              label={o.label}
              selected={city === o.id}
              onPress={() => {
                setCity(o.id);
                setOpen("");
              }}
            />
          ))}
        </View>
      )}
      <Field
        accessibilityLabel="저장한 곳 검색"
        placeholder="이름·메모로 찾기"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        style={{ minHeight: 40, marginBottom: 12 }}
      />
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: ui.danger, marginBottom: 8 }}>
          {error}
        </Text>
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, color: ui.ink, marginBottom: 8 }}>
          {message}
        </Text>
      )}

      {!chapter && (
        <View style={{ marginBottom: 18 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: ui.muted, marginBottom: 4 }}>목차</Text>
          {!sections.length && (
            <Text style={{ fontSize: 16, color: ui.muted, lineHeight: 22 }}>
              {query ? "찾는 장소가 없어요." : "아직 저장한 장소가 없어요. 보관함이나 여행의 가고 싶은 곳에 저장하면 여기에 모여요."}
            </Text>
          )}
          {sections.map((c, i) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityLabel={`${c.label} 챕터 열기, ${c.entries.length}곳`}
              onPress={() => {
                setChapter(c.id);
                setOpen("");
              }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 9,
                borderBottomWidth: 1,
                borderBottomColor: ui.line,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ width: 26, fontSize: 16, color: ui.muted }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 16, color: ui.ink }}>
                {c.label} <Text style={{ fontSize: 16, color: ui.muted }}>{c.hint}</Text>
              </Text>
              <Text style={{ fontSize: 16, color: ui.muted, marginRight: 4 }}>{c.entries.length}</Text>
              <Ionicons name="chevron-forward" size={16} color={ui.muted} />
            </Pressable>
          ))}
        </View>
      )}
      {!!chapter && (
        <Action
          title="← 목차로"
          tone="link"
          onPress={() => {
            setChapter("");
            setOpen("");
            setAdding("");
          }}
        />
      )}

      {shown.map((c) => (
        <View key={c.id} style={{ marginBottom: 22 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", borderBottomWidth: 2, borderBottomColor: ui.ink, paddingBottom: 6 }}>
            <Text style={{ flex: 1, fontSize: 19, fontWeight: "700", color: ui.ink }}>
              {c.label} <Text style={{ fontSize: 16, fontWeight: "400", color: ui.muted }}>{c.entries.length}곳</Text>
            </Text>
            {c.id !== "etc" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${c.label}에 장소 추가`}
                hitSlop={8}
                onPress={() => {
                  setAdding(adding === c.id ? "" : c.id);
                  setMessage("");
                }}
              >
                <Text style={{ fontSize: 16, color: ui.accent }}>{adding === c.id ? "닫기" : "＋ 추가"}</Text>
              </Pressable>
            )}
          </View>
          {adding === c.id && (
            <AddPlace
              chapter={c.id}
              trips={live}
              scope={scope}
              onDone={(text, name) => {
                setMessage(text);
                if (name) {
                  pick(name, [...new Set([c.id, ...guessChapters({ name }).filter((x) => x !== "etc")])]);
                  setAdding("");
                }
              }}
              add={(tripId, m, note) => {
                const r = store.addManualPlace(tripId, m.name, m.address, chapterLabel(c.id));
                if (r.ok && note.trim() && r.placeIds?.[0]) store.setPlaceNote(tripId, r.placeIds[0], note.trim());
                return r;
              }}
            />
          )}
          {c.entries.map((e) => {
            const id = `${c.id}:${e.key}`;
            const expanded = open === id;
            const others = e.chapters.filter((x) => x !== c.id).map(chapterLabel);
            const dates = [...new Set(e.homes.flatMap((h) => h.scheduled))].sort();
            const where = [
              e.area && e.area !== cityOf(e) ? e.area : "",
              scope === "all" ? [...new Set(e.homes.map((h) => h.tripName))].join(", ") : "",
              e.library && !e.homes.length ? "내 보관함" : "",
            ].filter(Boolean);
            return (
              <View key={id} style={{ borderBottomWidth: 1, borderBottomColor: ui.line }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => {
                    setOpen(expanded ? "" : id);
                    setEditing("");
                  }}
                  style={{ paddingVertical: 11 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                    <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: ui.ink }}>{e.name}</Text>
                    {!city && !!cityOf(e) && (
                      <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue, backgroundColor: ui.blueSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" }}>
                        {cityName(cityOf(e))}
                      </Text>
                    )}
                    {dates.length > 0 && (
                      <Text style={{ fontSize: 16, color: ui.accent }}>일정 {dates.map((d) => dateLabel(d)).join(", ")}</Text>
                    )}
                  </View>
                  {!!where.length && (
                    <Text style={{ fontSize: 16, color: ui.muted, marginTop: 2 }}>{where.join(" · ")}</Text>
                  )}
                  {!!e.note && (
                    <Text style={{ fontSize: 16, color: ui.ink, lineHeight: 22, marginTop: 4 }} numberOfLines={expanded ? undefined : 3}>
                      {e.note}
                    </Text>
                  )}
                  {!!others.length && (
                    <Text style={{ fontSize: 16, color: ui.muted, marginTop: 4 }}>함께 있는 챕터 · {others.join(", ")}</Text>
                  )}
                </Pressable>
                {expanded && (
                  <View style={{ paddingBottom: 12 }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16 }}>
                      {e.homes.length > 0 && (
                        <Action title={dates.length ? "장소 열기 · 메모" : "일정에 넣기 · 메모"} tone="link" onPress={() => openPlace(e)} />
                      )}
                      <Action
                        title={editing === id ? "챕터 고르기 닫기" : "챕터 바꾸기"}
                        tone="link"
                        onPress={() => setEditing(editing === id ? "" : id)}
                      />
                      {!e.homes.length && e.library && (
                        <Action
                          title="보관함에서 여행에 연결"
                          tone="link"
                          onPress={() => router.push({ pathname: "/inbox", params: { tab: "library" } })}
                        />
                      )}
                      {!!e.sourceUrl && <Action title="원본 보기" tone="link" onPress={() => Linking.openURL(e.sourceUrl!)} />}
                    </View>
                    {editing === id && (
                      <View style={{ marginTop: 4 }}>
                        <Text style={{ fontSize: 16, color: ui.muted, marginBottom: 6 }}>
                          들어갈 챕터를 모두 골라 주세요.{e.picked ? "" : " 지금은 이름·메모로 자동 분류된 상태예요."}
                        </Text>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                          {CHAPTERS.filter((x) => x.id !== "etc").map((x) => {
                            const on = e.chapters.includes(x.id);
                            return (
                              <Chip
                                key={x.id}
                                label={on ? `${x.label} ✓` : x.label}
                                selected={on}
                                onPress={() => {
                                  const base = e.chapters.filter((y) => y !== "etc");
                                  if (on && base.length === 1) return setMessage("챕터는 하나 이상 있어야 해요. 다른 챕터를 먼저 고른 뒤 빼 주세요.");
                                  const next = on ? base.filter((y) => y !== x.id) : [...base, x.id];
                                  pick(e.name, next);
                                  setMessage("");
                                  // Taken out of the chapter being read: the row leaves this list.
                                  if (on && x.id === c.id) {
                                    setOpen("");
                                    setEditing("");
                                    setMessage(`${e.name}을(를) ${c.label}에서 뺐어요. ${next.map(chapterLabel).join(", ")}에 있어요.`);
                                  }
                                }}
                              />
                            );
                          })}
                        </View>
                        {e.picked && (
                          <Action
                            title="자동 분류로 되돌리기"
                            tone="link"
                            onPress={() => {
                              pick(e.name, []);
                              setOpen("");
                              setEditing("");
                            }}
                          />
                        )}
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ))}
    </Page>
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
  chapter: ChapterId;
  trips: Trip[];
  scope: string;
  add: (tripId: string, match: { name: string; address: string }, note: string) => { ok: boolean; message: string };
  onDone: (message: string, savedName?: string) => void;
}) {
  const [tripId, setTripId] = useState(() => defaultTrip(trips, scope));
  const trip = trips.find((t) => t.id === tripId);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<GoogleMatch>();
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  if (!trips.length)
    return <Text style={{ fontSize: 16, color: ui.muted, marginTop: 10 }}>먼저 여행을 만들어 주세요. 장소는 여행의 가고 싶은 곳에 저장돼요.</Text>;
  const cities = trip ? tripCities(trip) : [];
  const finalAddress = picked?.address || address.trim();
  const finalName = (picked?.name || name).trim();
  return (
    <View style={{ paddingTop: 12, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: ui.line }}>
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
      <Action
        title={`${chapterLabel(chapter)}에 저장`}
        tone="primary"
        disabled={!tripId || finalName.length < 2 || !finalAddress}
        onPress={() => {
          const r = add(tripId, { name: finalName, address: finalAddress }, note);
          onDone(r.ok ? `${finalName}을(를) ${trip?.name || "여행"}의 가고 싶은 곳과 ${chapterLabel(chapter)} 챕터에 저장했어요.` : r.message, r.ok ? finalName : undefined);
        }}
      />
    </View>
  );
}
