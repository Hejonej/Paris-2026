import { formatSeconds } from "./duration";
import React, { useEffect, useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import type { TravelMode } from "./data";
import type { RouteFact } from "./routeFacts";
import { liveLeg } from "./liveRoutes";
import { modeLabels } from "./routing";
import { ui } from "./theme";
import { Ionicons } from "@expo/vector-icons";
const MODE_ICON: Record<TravelMode, React.ComponentProps<typeof Ionicons>["name"]> = {
  walking: "walk-outline",
  transit: "bus-outline",
  driving: "car-outline",
};
/** From here a walk is worth a second look (take a tram?), so it is no longer just a caption. */
const LONG_WALK_SECONDS = 20 * 60;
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
  line = false,
}: {
  from: string;
  to: string;
  mode: TravelMode;
  pendingTransit?: boolean;
  unavailableTransit?: boolean;
  /** One quiet line for a folded schedule: "도보 13분 · 1.0km". */
  compact?: boolean;
  /** With compact: an icon instead of the mode's name. A long move or a ride stands out a little. */
  line?: boolean;
}) {
  const [fact, setFact] = useState<RouteFact>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const needsMap = mode === "transit" && (pendingTransit || unavailableTransit);
  useEffect(() => {
    setFact(undefined);
    setError("");
    if (needsMap) {
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    liveLeg(from, to, mode, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setFact(value);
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
  }, [from, to, mode, needsMap, retry]);
  if (compact && line) {
    const long = needsMap || mode !== "walking" || (!!fact && fact.durationSeconds >= LONG_WALK_SECONDS);
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name={MODE_ICON[mode]} size={16} color={long ? ui.ink : ui.faint} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 22, color: ui.muted }}>
          {needsMap ? (
            "대중교통 시간 미확인"
          ) : fact ? (
            <>
              <Text style={long && { fontWeight: "600", color: ui.ink }}>{formatSeconds(fact.durationSeconds)}</Text>
              {` · ${distanceText(fact.distanceMeters)}`}
            </>
          ) : busy ? (
            "시간 불러오는 중…"
          ) : (
            modeLabels[mode]
          )}
        </Text>
        {long && <Ionicons name="chevron-down" size={16} color={ui.faint} />}
      </View>
    );
  }
  if (compact)
    return (
      <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: ui.muted }}>
        {needsMap
          ? "대중교통 시간 미확인"
          : fact
            ? `${modeLabels[mode]} ${formatSeconds(fact.durationSeconds)} · ${distanceText(fact.distanceMeters)}`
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
            Linking.openURL(
              "https://www.google.com/maps/dir/?api=1&origin=" +
                encodeURIComponent(from) +
                "&destination=" +
                encodeURIComponent(to) +
                "&travelmode=transit",
            ).catch(() => setError("지도를 열지 못했어요."))
          }
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: ui.blue }}>
            Google Maps에서 전철·버스 확인 ↗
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
              {distanceText(fact.distanceMeters)} · {modeLabels[mode]}
            </Text>
          </View>
          <Text style={{ fontSize: 16, lineHeight: 22, letterSpacing: -0.2, color: ui.faint }}>
            Google Maps 기준 ·{" "}
            {new Date(fact.retrievedAt).toLocaleTimeString("ko-KR", {
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            조회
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
