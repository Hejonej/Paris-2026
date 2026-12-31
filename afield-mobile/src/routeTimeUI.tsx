import { formatSeconds } from "./duration";
import React, { useEffect, useState } from "react";
import { View, Text, Pressable } from "react-native";
import type { TravelMode } from "./data";
import { shownRide, type RouteFact } from "./routeFacts";
import { liveLeg } from "./liveRoutes";
import { modeLabels, routeUrl } from "./routing";
import { inChina, type Here } from "./chinaMaps";
import { openMap } from "./openMap";
import { ui } from "./theme";
import { Ionicons } from "@expo/vector-icons";
const MODE_ICON: Record<TravelMode, React.ComponentProps<typeof Ionicons>["name"]> = {
  walking: "walk-outline",
  transit: "bus-outline",
  driving: "car-outline",
};
/** From here a walk is worth a second look (take a tram?), so it is no longer just a caption. */
const LONG_WALK_SECONDS = 20 * 60;
/** "14:00" → "오후 2시", "09:30" → "오전 9시 30분". */
const clockText = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
};
const distanceText = (m: number) => (m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`);
/** Where a move starts and ends, as two labelled stops joined by a thin line. */
export function RouteEnds({ from, to }: { from: string; to: string }) {
  const row = (label: string, name: string, end: boolean) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 30 }}>
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          borderWidth: 1,
          borderColor: ui.charcoal,
          backgroundColor: end ? ui.charcoal : "transparent",
        }}
      />
      <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>{label}</Text>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: end ? "600" : "400", color: ui.ink }}>
        {name}
      </Text>
    </View>
  );
  return (
    <View accessible accessibilityLabel={`${from}에서 ${to}까지`} style={{ marginBottom: 8 }}>
      <View style={{ position: "absolute", left: 3, top: 20, bottom: 20, width: 1, backgroundColor: "#CFCFCF" }} />
      {row("출발", from, false)}
      {row("도착", to, true)}
    </View>
  );
}
export function RouteTime({
  from,
  to,
  mode,
  pendingTransit = false,
  unavailableTransit = false,
  compact = false,
  departAt,
  line = false,
  here,
}: {
  from: string;
  to: string;
  mode: TravelMode;
  pendingTransit?: boolean;
  unavailableTransit?: boolean;
  /** Local time of leaving, for the timetable: "2026-12-28T15:00". */
  departAt?: string;
  /** One quiet line for a folded schedule: "도보 13분 · 1.0km". */
  compact?: boolean;
  /** With compact: an icon in front, for the pill on the timeline. A long move or a ride is bold. */
  line?: boolean;
  /** Cities of the day: in China the time is looked up in 고덕지도, not Google. */
  here?: Here;
}) {
  const [fact, setFact] = useState<RouteFact>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const china = inChina(to, here);
  const needsMap = mode === "transit" && (pendingTransit || unavailableTransit);
  useEffect(() => {
    setFact(undefined);
    setError("");
    if (needsMap || china) {
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    liveLeg(from, to, mode, controller.signal, departAt)
      .then((value) => {
        if (!controller.signal.aborted) setFact(shownRide(value));
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e && typeof e.message === "string"
              ? e.message
              : "이동 시간을 불러오지 못했어요.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [from, to, mode, needsMap, china, retry, mode === "transit" ? departAt : ""]);
  const label = fact?.ferry ? "페리" : modeLabels[mode];
  if (china && !compact)
    return (
      <View style={{ gap: 4 }}>
        <Pressable
          accessibilityRole="link"
          onPress={() => openMap(routeUrl(from, to, mode, here)).catch(() => setError("지도를 열지 못했어요."))}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.ink }}>고덕지도에서 이동 시간 보기 ↗</Text>
        </Pressable>
        {!!error && <Text>{error}</Text>}
      </View>
    );
  if (compact && line) {
    const long = needsMap || mode !== "walking" || (!!fact && fact.durationSeconds >= LONG_WALK_SECONDS);
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name={fact?.ferry ? "boat-outline" : MODE_ICON[mode]} size={16} color={long ? ui.ink : ui.faint} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 22, color: ui.muted }}>
          {needsMap && !china ? (
            "대중교통 시간 미확인"
          ) : fact ? (
            <>
              <Text style={long && { fontWeight: "600", color: ui.ink }}>{`${label} ${formatSeconds(fact.durationSeconds)}`}</Text>
              {fact.quicker
                ? ` · ${clockText(fact.quicker.leavesAt)} ${fact.quicker.ferry ? "배" : "차"} ${formatSeconds(fact.quicker.durationSeconds)}`
                : ` · ${distanceText(fact.distanceMeters)}`}
            </>
          ) : busy ? (
            "시간 불러오는 중…"
          ) : (
            modeLabels[mode]
          )}
        </Text>
      </View>
    );
  }
  if (compact)
    return (
      <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
        {needsMap && !china
          ? "대중교통 시간 미확인"
          : fact
            ? `${label} ${formatSeconds(fact.durationSeconds)} · ${distanceText(fact.distanceMeters)}`
            : busy
              ? `${modeLabels[mode]} 시간 불러오는 중…`
              : modeLabels[mode]}
      </Text>
    );
  if (needsMap)
    return (
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 16, lineHeight: 22, color: ui.blue }}>
          대중교통 소요시간 미확인
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            openMap(routeUrl(from, to, "transit")).catch(() => setError("지도를 열지 못했어요."))
          }
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>
            {`${inChina(to) ? "고덕지도" : "Google Maps"}에서 전철·버스 확인 ↗`}
          </Text>
        </Pressable>
        {!!error && <Text>{error}</Text>}
      </View>
    );
  return (
    <View style={{ gap: 2 }}>
      {fact ? (
        <>
          {/* Time first, then distance, then where the number came from. */}
          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
            <Text style={{ fontSize: 21, lineHeight: 28, fontWeight: "600", letterSpacing: -0.3, color: ui.ink }}>
              {formatSeconds(fact.durationSeconds)}
            </Text>
            <Text style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
              {distanceText(fact.distanceMeters)} · {label}
              {fact.ferry && fact.ferrySeconds ? `(배 타는 시간 ${formatSeconds(fact.ferrySeconds)})` : ""}
            </Text>
          </View>
          {!!fact.quicker && (
            <Text style={{ fontSize: 16, lineHeight: 22, color: ui.ink }}>
              {`${clockText(fact.quicker.leavesAt)}에 떠나는 ${fact.quicker.ferry ? "페리를" : "차편을"} 타면 ${formatSeconds(fact.quicker.durationSeconds)}`}
            </Text>
          )}
          <Text style={{ fontSize: 16, lineHeight: 22, letterSpacing: -0.2, color: ui.faint }}>
            Google Maps 기준 ·{" "}
            {fact.departAt
              ? `${clockText(fact.departAt.slice(11))} 출발`
              : `${new Date(fact.retrievedAt).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })} 조회`}
          </Text>
        </>
      ) : (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => setRetry((v) => v + 1)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, color: ui.muted, fontWeight: "600", textDecorationLine: busy ? "none" : "underline" }}>
            {busy
              ? `${modeLabels[mode]} 시간 불러오는 중…`
              : `${modeLabels[mode]} 시간 다시 불러오기`}
          </Text>
        </Pressable>
      )}
      {!!error && (
        <Text
          accessibilityRole="alert"
          style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}
        >
          {error}
        </Text>
      )}
    </View>
  );
}
