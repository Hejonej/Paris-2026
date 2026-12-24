import React, { useMemo, useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Image, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { AppHeader } from "../appHeader";
import { Action, Field, Page } from "../ui";
import { Tick } from "../tick";
import { searchCities, cities } from "../cities";
import { DateRange } from "../tripFields";
import { LinkRow, StartChoices, type StartWay } from "../startUI";
import { CoverCredit, CoverImage } from "../tripCards";
import { useCoverPhotos } from "../placePhotoUI";
import { cityPhoto, tripCover } from "../tripCover";
import { flightPlan, flightTrip, koCity, nextStep, suggestName } from "../tripStart";
import { savedFor } from "../connect";
import { flightSummary, parseFlightText, type FlightCandidate } from "../flightCapture";
import { requestFlightExtraction } from "../flightExtraction";
import { uploadImages } from "../captureMedia";
import { cityName } from "../segments";
import { placeText } from "../placeText";
import { routeValue } from "../route";
import { localToday } from "../planner";
import { useTrips } from "../store";
import { useInbox } from "../inboxStore";
import { editHaptic } from "../haptics";
import { cardLayer, radius, ui } from "../theme";

type Step = "how" | StartWay | "check" | "ready";
const uid = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
/** Shown before anything is typed. Few on purpose: each photo counts in the monthly limit. */
const IDEAS = ["Tokyo", "Paris", "Bangkok", "Melbourne"]
  .map((name) => cities.find((c) => c.name === name))
  .filter((c) => !!c);

// 새로운 여행, by how it started (user decision 12-24): a booking fills the dates and cities, a city
// alone is enough, and with nothing decided no trip is made at all. The trip exists after one choice;
// its name and dates stay editable right there.
export default function NewTrip() {
  const router = useRouter();
  const way = routeValue(useLocalSearchParams<{ way?: string }>().way);
  const store = useTrips();
  const inbox = useInbox();
  const today = localToday();
  const [step, setStep] = useState<Step>(way === "booked" || way === "city" ? way : "how");
  const [flights, setFlights] = useState<{ flight: FlightCandidate; on: boolean }[]>([]);
  const [tripId, setTripId] = useState("");
  // The way this trip came to be, for going back a step.
  const [from, setFrom] = useState<StartWay>("city");
  const making = useRef(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/chapters"));
  function back() {
    Keyboard.dismiss();
    if (step === "check") return setStep("booked");
    if (step === "ready") {
      // Only the city was chosen and nothing saved yet: picking again replaces it instead of leaving a stray trip.
      if (store.discardTrip(tripId)) {
        setTripId("");
        return setStep(from);
      }
      return close();
    }
    if (step === "how" || way) return close();
    setStep("how");
  }
  function startCity(city: string, country: string) {
    if (making.current) return;
    making.current = true;
    const r = store.startTrip({ name: suggestName(city, store.trips), city, country, start: "", end: "" });
    making.current = false;
    if (!r.ok || !r.id) return r.message;
    Keyboard.dismiss();
    editHaptic();
    setTripId(r.id);
    setFrom("city");
    setStep("ready");
  }
  const trip = store.trips.find((t) => t.id === tripId);
  const canGoBack = step === "check" || (step === "ready" ? from === "city" && !!trip && !trip.candidates.length : step !== "how" && !way);
  return (
    <View style={{ flex: 1, backgroundColor: ui.bg }}>
      <AppHeader
        title=""
        sheet={Platform.OS === "ios"}
        line={false}
        backContent={
          <Pressable accessibilityRole="button" accessibilityLabel={canGoBack ? "이전 단계" : "닫기"} onPress={canGoBack ? back : close} style={styles.close}>
            <Ionicons name={canGoBack ? "chevron-back" : "close"} size={26} color={ui.ink} />
          </Pressable>
        }
      />
      {step === "how" && (
        <Page>
          <Text accessibilityRole="header" lineBreakStrategyIOS="hangul-word" style={styles.title}>여행은 어떻게 시작됐나요?</Text>
          <StartChoices onPick={setStep} onCollect={() => router.replace("/inbox")} />
        </Page>
      )}
      {step === "city" && <PickCity onPick={startCity} />}
      {step === "booked" && (
        <ReadBooking
          onFound={(found) => {
            setFlights(found.map((flight) => ({ flight, on: true })));
            setStep("check");
          }}
          onCity={() => setStep("city")}
        />
      )}
      {step === "check" && (
        <CheckFlights
          rows={flights}
          setRows={setFlights}
          onMade={(id) => {
            setTripId(id);
            setFrom("booked");
            setStep("ready");
          }}
        />
      )}
      {step === "ready" && trip && <Ready key={trip.id} trip={trip} saved={savedFor(store.trips, inbox.state, trip, today)} />}
    </View>
  );
}

/** Imported names can carry their note: "PAMM — 수채화 텍스타일" is PAMM in a list. */
const shortName = (name: string) => placeText(name).split(" — ")[0].trim() || placeText(name);

function PickCity({ onPick }: { onPick: (city: string, country: string) => string | undefined }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const typed = text.trim();
  const results = useMemo(() => (typed ? searchCities(typed) : []), [typed]);
  useCoverPhotos(IDEAS.map((c) => cityPhoto(c.name, c.country)!));
  const pick = (city: string, country: string) => setError(onPick(city, country) || "");
  return (
    <Page>
      <Text accessibilityRole="header" lineBreakStrategyIOS="hangul-word" style={styles.title}>어디로 떠날까요?</Text>
      <View style={styles.search}>
        <Ionicons name="search" size={20} color={ui.muted} />
        <TextInput
          accessibilityLabel="도시"
          placeholder="도시 이름"
          placeholderTextColor={ui.muted}
          value={text}
          onChangeText={setText}
          maxLength={60}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={styles.searchInput}
        />
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {typed ? (
        <>
          {results.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${c.name}, ${c.country} 선택`} onPress={() => pick(c.name, c.country)} style={({ pressed }) => [styles.city, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={styles.cityName}>{koCity(c.name)}</Text>
              <Text numberOfLines={1} style={styles.muted}>{[koCity(c.name) !== c.name ? c.name : "", c.country].filter(Boolean).join(", ")}</Text>
            </Pressable>
          ))}
          {!results.length && (
            <Pressable accessibilityRole="button" onPress={() => pick(typed, "")} style={styles.city}>
              <Text style={styles.cityName}>{`‘${typed}’로 시작하기`}</Text>
              <Text style={styles.muted}>목록에 없는 곳이에요</Text>
            </Pressable>
          )}
          <Text style={[styles.muted, { marginTop: 16 }]}>도시 정보 GeoNames (CC BY 4.0)</Text>
        </>
      ) : (
        <View style={styles.ideas}>
          {IDEAS.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${c.name}, ${c.country} 선택`} onPress={() => pick(c.name, c.country)} style={({ pressed }) => ({ width: "48%", opacity: pressed ? 0.75 : 1 })}>
              <CityTile city={c.name} country={c.country} />
              <Text style={styles.cityName}>{koCity(c.name)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Page>
  );
}
function CityTile({ city, country }: { city: string; country: string }) {
  const { uri, google } = tripCover({ id: "", name: "", city, country, start: "", end: "", days: [], candidates: [] }, "");
  return (
    <View style={styles.tile}>
      <CoverImage uri={uri} google={google} small />
    </View>
  );
}

function ReadBooking({ onFound, onCity }: { onFound: (list: FlightCandidate[]) => void; onCity: () => void }) {
  const year = Number(localToday().slice(0, 4));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const found = (list: FlightCandidate[]) =>
    list.length ? onFound(list) : setNote("항공편을 찾지 못했어요. 출발·도착 시각과 공항이 보이는 화면인지 확인해 주세요.");
  async function fromPhoto() {
    if (busy) return;
    setNote("");
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 4, quality: 1, exif: false }).catch(() => undefined);
    if (!picked || picked.canceled || !picked.assets?.length) return;
    setBusy(true);
    try {
      const images = await uploadImages(picked.assets.map((a, i) => ({ id: "f" + i, uri: a.uri, width: a.width, height: a.height })));
      found(await requestFlightExtraction(images, year));
    } catch (e) {
      setNote(e && typeof e === "object" && "message" in e ? String(e.message) : "항공권을 읽지 못했어요. 예약 내역 글자로 넣어 볼 수 있어요.");
      setTyping(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <Text accessibilityRole="header" lineBreakStrategyIOS="hangul-word" style={styles.title}>항공권을 보여 주세요</Text>
      <Text style={styles.lead}>날짜와 도시는 Afield가 채울게요. 왕복이나 여러 구간이면 캡처를 함께 골라 주세요.</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="항공권 캡처 고르기" disabled={busy} onPress={fromPhoto} style={({ pressed }) => [styles.drop, { opacity: pressed ? 0.7 : 1 }]}>
        {busy ? <ActivityIndicator /> : <Ionicons name="scan-outline" size={34} color={ui.ink} />}
        <Text style={styles.cityName}>{busy ? "항공권 읽는 중…" : "항공권 캡처 고르기"}</Text>
      </Pressable>
      {!!note && <Text accessibilityRole="alert" style={[styles.lead, { marginTop: 12, marginBottom: 0 }]}>{note}</Text>}
      <View style={{ marginTop: 12 }}>
        {!typing && (
          <LinkRow
            icon="clipboard-outline"
            text="복사한 예약 내역 붙여넣기"
            onPress={async () => {
              const copied = (await Clipboard.getStringAsync().catch(() => "")).trim();
              const list = copied ? parseFlightText(copied, year) : [];
              setText(copied);
              setTyping(true);
              if (copied) found(list);
            }}
          />
        )}
        {typing && (
          <>
            <Field accessibilityLabel="예약 내역 글자" multiline value={text} onChangeText={setText} placeholder={"예약 메일의 글자를 붙여 넣어 주세요"} style={{ minHeight: 120, textAlignVertical: "top" }} />
            <Action title="항공편 찾기" secondary disabled={!text.trim()} onPress={() => found(parseFlightText(text, year))} />
          </>
        )}
        <LinkRow icon="location-outline" text="도시만 고르고 시작하기" onPress={onCity} last />
      </View>
    </Page>
  );
}

function CheckFlights({ rows, setRows, onMade }: { rows: { flight: FlightCandidate; on: boolean }[]; setRows: (rows: { flight: FlightCandidate; on: boolean }[]) => void; onMade: (id: string) => void }) {
  const store = useTrips();
  const made = flightTrip(rows.filter((r) => r.on).map((r) => r.flight));
  // The traveler's own dates win over the ones read from the flights.
  const [dates, setDates] = useState<{ start: string; end: string }>();
  const [error, setError] = useState("");
  const start = dates?.start || made.start;
  const end = dates?.end || made.end;
  const plan = made.picked.length ? flightPlan(made.picked, start, end, uid) : undefined;
  const stays = plan?.segments.length ? plan.segments : [];
  const city = stays[0]?.city || made.city;
  function make() {
    if (!plan) return;
    const r = store.startTrip({
      name: suggestName(city, store.trips),
      city,
      country: stays[0]?.country || made.country,
      start,
      end,
      segments: stays,
      flights: plan.flights,
    });
    if (!r.ok || !r.id) return setError(r.message);
    editHaptic();
    onMade(r.id);
  }
  return (
    <Page footer={<Action title="맞아요, 여행 만들기" disabled={!plan} onPress={make} />}>
      <Text accessibilityRole="header" lineBreakStrategyIOS="hangul-word" style={styles.title}>이게 맞나요?</Text>
      <View style={styles.summary}>
        <Text style={styles.summaryCity}>{stays.length ? stays.map((s) => cityName(s.city)).join(" → ") : cityName(city) || "항공편을 골라 주세요"}</Text>
        <DateRange start={start} end={end} onChange={(a, b) => setDates(a ? { start: a, end: b } : undefined)} />
        {!made.returns && !dates && !!plan && (
          <Text style={[styles.lead, { marginTop: 10, marginBottom: 0 }]}>돌아오는 항공편이 없어요. 날짜를 눌러 돌아오는 날을 고르거나, 나중에 바꿔도 돼요.</Text>
        )}
      </View>
      <Text style={styles.section}>{`찾은 항공편 ${rows.length}`}</Text>
      {rows.map((r, i) => {
        const s = flightSummary(r.flight);
        return (
          <Pressable
            key={i}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: r.on }}
            accessibilityLabel={`${s.title} 넣기`}
            onPress={() => setRows(rows.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}
            style={[styles.flight, { opacity: r.on ? 1 : 0.5 }]}
          >
            <Tick on={r.on} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.cityName}>{s.title}</Text>
              <Text style={styles.muted}>{s.detail}</Text>
            </View>
          </Pressable>
        );
      })}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </Page>
  );
}

function Ready({ trip, saved }: { trip: import("../data").Trip; saved: import("../connect").SavedPick[] }) {
  const router = useRouter();
  const store = useTrips();
  const inbox = useInbox();
  const today = localToday();
  const [name, setName] = useState(trip.name);
  const [error, setError] = useState("");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  // The offer as it was accepted, so it can be taken back in the same place.
  const [connected, setConnected] = useState<{ count: number; library: string[] }>();
  const { uri, google } = tripCover(trip, today);
  useCoverPhotos(google ? [google] : []);
  const picks = saved.filter((s) => !off.has(s.key));
  const city = koCity(trip.city);

  function change(patch: Partial<{ name: string; start: string; end: string }>) {
    const r = store.edit(trip.id, { name: trip.name, city: trip.city, country: trip.country, start: trip.start, end: trip.end, ...patch });
    setError(r.ok ? "" : r.message);
    return r.ok;
  }
  function rename() {
    const next = name.trim();
    if (!next) return setName(trip.name);
    if (next !== trip.name) change({ name: next });
  }
  function connect() {
    const r = store.connectSaved(trip.id, picks);
    if (!r.ok) return setError(r.message);
    const library = picks.flatMap((p) => (p.libraryId ? [p.libraryId] : []));
    inbox.markLinked(library, trip.id, true);
    editHaptic();
    setError("");
    setConnected({ count: picks.length, library });
  }
  function undo() {
    if (!connected) return;
    const r = store.undoConnect(trip.id);
    if (!r.ok) return setError(r.message);
    inbox.markLinked(connected.library, trip.id, false);
    setConnected(undefined);
  }
  // Each way in opens on top of the trip's home, so 뒤로 lands in the new trip.
  function go(to: "collect" | "book" | "plan" | "stay" | "home" | "cities") {
    rename();
    const params = { tripId: trip.id };
    router.replace({ pathname: "/trip/[tripId]", params });
    if (to === "home") return;
    if (to === "collect") return router.push({ pathname: "/trip/[tripId]/instagram", params });
    // Bookings and plans hang on dates; without them the first thing to settle is the dates.
    if (to === "cities" || !trip.start) return router.push({ pathname: "/trip/[tripId]/edit", params });
    if (to === "stay") return router.push({ pathname: "/trip/[tripId]/plan", params: { ...params, focus: "stays" } });
    router.push({ pathname: "/trip/[tripId]/plan", params: to === "book" ? { ...params, focus: "flights" } : params });
  }
  const next = nextStep(trip);
  const offer = saved.length > 0 && !connected;
  const ways = [
    { id: "collect", icon: "bookmark-outline", text: "장소 모으기" },
    { id: "book", icon: "airplane-outline", text: "항공·숙소 넣기" },
    { id: "plan", icon: "calendar-outline", text: "일정 만들기" },
  ] as const;
  const others = ways.filter((w) => offer || w.id !== (next.id === "stay" ? "book" : next.id));
  return (
    <Page footer={<Action title={offer ? "여행 홈으로" : next.action} secondary={offer} onPress={() => go(offer ? "home" : next.id)} />}>
      <View style={styles.cover}>
        <CoverImage uri={uri} google={google} />
      </View>
      <CoverCredit google={google} />
      <View style={styles.nameRow}>
        <TextInput
          accessibilityLabel="여행 이름"
          value={name}
          onChangeText={setName}
          onBlur={rename}
          onSubmitEditing={rename}
          maxLength={60}
          returnKeyType="done"
          selectTextOnFocus
          style={styles.name}
        />
        <Ionicons name="pencil" size={18} color={ui.muted} />
      </View>
      {!!trip.segments?.length && <Text style={styles.muted}>{trip.segments.map((s) => cityName(s.city)).join(" → ")}</Text>}
      <DateRange start={trip.start} end={trip.end} onChange={(start, end) => change({ start, end })} />
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {offer && (
        <View style={styles.offer}>
          <Text lineBreakStrategyIOS="hangul-word" style={styles.offerTitle}>{trip.segments?.length ? `연결할 수 있는 장소가 ${saved.length}곳 있어요` : `저장해 둔 ${city} 장소가 ${saved.length}곳 있어요`}</Text>
          <Text numberOfLines={open ? undefined : 2} style={styles.muted}>
            {open ? "뺄 곳은 눌러서 꺼 주세요." : saved.slice(0, 5).map((s) => shortName(s.name)).join(", ")}
          </Text>
          {open &&
            saved.map((s) => (
              <Pressable
                key={s.key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !off.has(s.key) }}
                accessibilityLabel={`${placeText(s.name)} 연결`}
                onPress={() =>
                  setOff((now) => {
                    const n = new Set(now);
                    if (!n.delete(s.key)) n.add(s.key);
                    return n;
                  })
                }
                style={styles.pickRow}
              >
                <Tick on={!off.has(s.key)} />
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 17, color: ui.ink }}>{shortName(s.name)}</Text>
                <Text numberOfLines={1} style={[styles.muted, { maxWidth: "40%" }]}>{s.from}</Text>
              </Pressable>
            ))}
          <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Action title={open ? "접기" : "고르기"} secondary onPress={() => setOpen(!open)} />
            </View>
            <View style={{ flex: 2 }}>
              <Action title={`${picks.length}곳 연결하기`} disabled={!picks.length} onPress={connect} />
            </View>
          </View>
        </View>
      )}
      {connected && (
        <View style={styles.undoRow}>
          <Ionicons name="checkmark-circle" size={22} color={ui.ink} />
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontSize: 17, color: ui.ink }}>{`${connected.count}곳을 연결했어요`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="장소 연결 되돌리기" onPress={undo} style={{ minHeight: 44, justifyContent: "center", paddingLeft: 12 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>되돌리기</Text>
          </Pressable>
        </View>
      )}
      <View style={{ marginTop: 16 }}>
        {!offer && <Text style={styles.nextText}>{next.text}</Text>}
        {others.map((w) => (
          <LinkRow key={w.id} icon={w.icon} text={w.text} onPress={() => go(w.id)} />
        ))}
        <LinkRow icon="add" text="다른 도시도 가요" onPress={() => go("cities")} last={offer} />
        {!offer && <LinkRow icon="home-outline" text="여행 홈으로" onPress={() => go("home")} last />}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  close: { width: 56, height: 48, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, lineHeight: 36, fontWeight: "700", letterSpacing: -0.7, color: ui.ink, marginBottom: 20 },
  lead: { fontSize: 17, lineHeight: 25, color: ui.muted, marginTop: -8, marginBottom: 20 },
  muted: { fontSize: 16, lineHeight: 23, color: ui.muted },
  error: { fontSize: 16, lineHeight: 23, color: ui.danger, marginVertical: 8 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 54, paddingHorizontal: 16, borderRadius: radius.control, borderWidth: 1, borderColor: ui.line, backgroundColor: ui.surface },
  searchInput: { flex: 1, minHeight: 52, fontSize: 18, color: ui.ink },
  city: { minHeight: 64, justifyContent: "center", borderBottomWidth: 1, borderColor: ui.hair },
  cityName: { fontSize: 17, lineHeight: 25, fontWeight: "600", color: ui.ink },
  ideas: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 16, marginTop: 24 },
  tile: { aspectRatio: 1.25, borderRadius: radius.control, overflow: "hidden", backgroundColor: ui.line, marginBottom: 6 },
  drop: { ...cardLayer, minHeight: 168, alignItems: "center", justifyContent: "center", gap: 12 },
  summary: { ...cardLayer, padding: 18, paddingBottom: 14 },
  summaryCity: { fontSize: 22, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4, color: ui.ink },
  section: { fontSize: 17, fontWeight: "700", color: ui.ink, marginTop: 24, marginBottom: 4 },
  flight: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 72, borderBottomWidth: 1, borderColor: ui.hair },
  cover: { height: 200, borderRadius: radius.card, overflow: "hidden", backgroundColor: ui.line },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  name: { flex: 1, minHeight: 48, fontSize: 28, fontWeight: "700", letterSpacing: -0.7, color: ui.ink, padding: 0 },
  offer: { marginTop: 20, padding: 18, gap: 8, borderRadius: radius.card, backgroundColor: ui.lemon },
  offerTitle: { fontSize: 18, lineHeight: 26, fontWeight: "700", color: ui.ink },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  undoRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, marginTop: 12, borderBottomWidth: 1, borderColor: ui.hair },
  nextText: { fontSize: 18, lineHeight: 26, fontWeight: "600", color: ui.ink, marginBottom: 4 },
});
