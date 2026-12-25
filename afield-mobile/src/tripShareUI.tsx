// "동행자에게 보내기": makes a view-only web link for one trip, keeps it up to date, turns it off.
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, AppState, Linking, Pressable, Share, Switch, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Sheet } from "./sheet";
import { Action } from "./ui";
import { ui } from "./theme";
import { useTrips } from "./store";
import { usePlaceBookOverrides } from "./placeBookStore";
import { placeKey } from "./placeBook";
import { DEFAULT_OPTIONS, TRIP_SHARE_KEY, createTripShares, datesLabel, shareUrl, sharedTrip, toggleDate } from "./tripShare";
import type { ShareOptions } from "./tripShare";
import type { Trip } from "./data";

const shares = createTripShares({
  fetch: (...a) => fetch(...a),
  read: () => AsyncStorage.getItem(TRIP_SHARE_KEY),
  write: (raw) => AsyncStorage.setItem(TRIP_SHARE_KEY, raw),
});
function useShares() {
  const all = useSyncExternalStore(shares.subscribe, shares.all, shares.all);
  const failures = useSyncExternalStore(shares.subscribe, shares.failures, shares.failures);
  useEffect(() => void shares.load(), []);
  return { all, failures };
}
export const useTripShare = (tripId?: string) => {
  const { all, failures } = useShares();
  return { share: tripId ? all[tripId] : undefined, failed: !!tripId && !!failures[tripId] };
};
function useBuild() {
  const { overrides } = usePlaceBookOverrides();
  return (trip: Trip, o: ShareOptions) => sharedTrip(trip, o, (name) => overrides.chapters[placeKey(name)]);
}

/** Mounted once: a few seconds after a shared trip changes, its link shows the change. */
export function TripShareSync() {
  const { trips } = useTrips();
  const { all } = useShares();
  const build = useBuild();
  const run = useRef<() => Promise<boolean>>(async () => true);
  run.current = async () => {
    let done = true;
    for (const id of Object.keys(shares.all())) {
      const trip = trips.find((t) => t.id === id);
      if (!trip) continue;
      // A trip put in the bin takes its link down with it.
      const ok = trip.deletedAt ? (await shares.remove(id)).ok : await shares.push(id, (o) => build(trip, o));
      done = done && ok;
    }
    return done;
  };
  useEffect(() => {
    if (!Object.keys(all).length) return;
    let timer: ReturnType<typeof setTimeout>;
    const later = (ms: number) => {
      timer = setTimeout(async () => {
        if (!(await run.current())) later(60_000);
      }, ms);
    };
    later(4000);
    // Leaving the app right after a change, or coming back online with the app.
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "inactive") void run.current();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips, all]);
  return null;
}

const CHOICES: [Exclude<keyof ShareOptions, "dates">, string][] = [
  ["stays", "숙소 이름·주소"],
  ["flights", "항공편"],
  ["wish", "아직 일정에 없는 가고 싶은 곳"],
  ["notes", "내가 쓴 메모"],
];

export function TripShareSheet({ trip, visible, onClose }: { trip: Trip; visible: boolean; onClose: () => void }) {
  const { share, failed } = useTripShare(trip.id);
  const build = useBuild();
  const [draft, setDraft] = useState<ShareOptions>(DEFAULT_OPTIONS);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (visible) {
      setNote("");
      setError("");
      setPicking(false);
    }
  }, [visible]);
  const options = share?.options || draft;
  const url = share ? shareUrl(share) : "";
  const change = (next: ShareOptions) => (share ? void shares.setOptions(trip.id, next) : setDraft(next));
  const all = trip.days.map((d) => d.date);
  const nothing = !!options.dates && !all.some((d) => options.dates!.includes(d));
  const say = (text: string, bad = false) => {
    setNote(bad ? "" : text);
    setError(bad ? text : "");
  };
  async function work(job: () => Promise<{ ok: boolean; message: string }>, done = "") {
    setBusy(true);
    say("");
    const r = await job();
    setBusy(false);
    say(r.ok ? done : r.message, !r.ok);
  }
  const create = () => {
    // Folded again, so 링크 보내기 is in view.
    setPicking(false);
    return work(() => shares.create(trip.id, draft, build(trip, draft)), "링크를 만들었어요. 이제 보내면 돼요.");
  };
  const send = () => Share.share({ message: `${trip.name} 여행 일정\n${url}` }).catch(() => say("공유 창을 열지 못했어요. ‘링크 복사’를 눌러 보세요.", true));
  const copy = () =>
    Clipboard.setStringAsync(url).then(
      () => say("링크를 복사했어요."),
      () => say("복사하지 못했어요. ‘링크 보내기’를 눌러 보세요.", true),
    );
  const off = () =>
    Alert.alert("링크를 끌까요?", "이미 보낸 링크로 더 이상 볼 수 없어요. 다시 켜면 새 링크가 만들어져요.", [
      { text: "취소", style: "cancel" },
      { text: "링크 끄기", style: "destructive", onPress: () => void work(() => shares.remove(trip.id), "링크를 껐어요. 1분쯤 뒤부터 열리지 않아요.") },
    ]);
  return (
    <Sheet visible={visible} title="동행자에게 보내기" onClose={onClose}>
      <Text style={body}>
        {share
          ? "링크가 켜져 있어요. 일정을 바꾸면 같은 링크에 저절로 반영돼요."
          : "동행자가 앱 없이도 일정을 볼 수 있는 링크예요. 보기만 되고 고칠 수는 없어요."}
      </Text>
      {share && (
        <>
          <Action title="링크 보내기" onPress={send} disabled={busy} />
          <Action title="링크 복사" tone="secondary" onPress={copy} disabled={busy} />
          <Action title="동행자 화면 미리 보기" tone="link" onPress={() => Linking.openURL(url).catch(() => say("브라우저를 열지 못했어요.", true))} />
        </>
      )}
      <Text style={[body, { fontWeight: "700", marginTop: 12, marginBottom: 0 }]}>링크에 보이는 것</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`보낼 날짜 고르기, 지금 ${datesLabel(all, options.dates)}`}
        accessibilityState={{ expanded: picking }}
        disabled={all.length < 2}
        onPress={() => setPicking(!picking)}
        style={[row, picking && { borderBottomWidth: 0 }]}
      >
        <Text style={{ fontSize: 17, color: ui.ink }}>날짜</Text>
        <Text style={{ flex: 1, fontSize: 16, color: nothing ? ui.danger : ui.muted, textAlign: "right" }}>{datesLabel(all, options.dates)}</Text>
        {all.length > 1 && <Ionicons name={picking ? "chevron-up" : "chevron-down"} size={18} color={ui.ink} />}
      </Pressable>
      {picking && (
        <View style={{ borderBottomWidth: 1, borderColor: ui.line, paddingBottom: 14 }}>
          <Text style={[body, { color: ui.muted }]}>
            {share ? "보낼 날짜만 눌러 주세요. 이미 보낸 링크도 고른 날짜로 바뀌어요." : "보낼 날짜만 눌러 주세요."}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <DateChip text="전체" on={!options.dates} disabled={busy} onPress={() => change({ ...options, dates: undefined })} />
            {all.map((d) => (
              <DateChip
                key={d}
                text={`${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${WEEK[new Date(d + "T00:00:00Z").getUTCDay()]}`}
                on={!!options.dates?.includes(d)}
                disabled={busy}
                onPress={() => change({ ...options, dates: toggleDate(all, options.dates, d) })}
              />
            ))}
          </View>
        </View>
      )}
      {CHOICES.map(([key, text]) => (
        <View key={key} style={row}>
          <Text style={label}>{text}</Text>
          <Switch
            accessibilityLabel={`${text} 링크에 넣기`}
            value={options[key]}
            disabled={busy}
            onValueChange={(v) => change({ ...options, [key]: v })}
            trackColor={{ true: ui.ink, false: ui.line }}
          />
        </View>
      ))}
      <Text style={[body, { color: ui.muted, marginTop: 12 }]}>
        링크를 받은 사람은 누구나 볼 수 있어요. 예약번호나 비밀번호로 보이는 글자는 가려지지만, 직접 쓴 글은 미리 보기로 한 번 확인해 주세요.
      </Text>
      {!share && <Action title={busy ? "만드는 중…" : "링크 만들기"} onPress={create} disabled={busy || nothing} />}
      {failed && !!share && <Text style={[body, { marginTop: 8 }]}>최근에 바꾼 내용은 아직 링크에 반영되지 않았어요. 인터넷에 연결되면 다시 보내요.</Text>}
      {!!note && <Text accessibilityLiveRegion="polite" style={[body, { marginTop: 8 }]}>{note}</Text>}
      {!!error && <Text accessibilityRole="alert" style={[body, { marginTop: 8, color: ui.danger }]}>{error}</Text>}
      {share && <Action title="링크 끄기" tone="link" onPress={off} disabled={busy} />}
    </Sheet>
  );
}
function DateChip({ text, on, disabled, onPress }: { text: string; on: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 44, width: "31%", borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center", borderColor: on ? ui.ink : ui.line, backgroundColor: on ? ui.lemon : ui.surface }}
    >
      <Text style={{ fontSize: 16, fontWeight: on ? "700" : "500", color: ui.ink }}>{text}</Text>
    </Pressable>
  );
}
const WEEK = "일월화수목금토";
const body = { fontSize: 16, lineHeight: 23, color: ui.ink, marginBottom: 8 } as const;
const label = { flex: 1, fontSize: 17, color: ui.ink } as const;
const row = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, borderBottomWidth: 1, borderColor: ui.line } as const;
