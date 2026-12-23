import { formatSeconds } from "./duration";
import React, { useEffect, useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import type { TravelMode } from "./data";
import type { RouteFact } from "./routeFacts";
import { liveLeg } from "./liveRoutes";
import { modeLabels } from "./routing";
import { ui } from "./theme";
const distanceText = (m: number) => (m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`);
export function RouteTime({
  from,
  to,
  mode,
  pendingTransit = false,
  unavailableTransit = false,
  compact = false,
}: {
  from: string;
  to: string;
  mode: TravelMode;
  pendingTransit?: boolean;
  unavailableTransit?: boolean;
  /** One quiet line for a folded schedule: "도보 13분 · 1.0km". */
  compact?: boolean;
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
  if (compact)
    return (
      <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 21, color: ui.muted }}>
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
          <Text style={{ fontSize: 21, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3, color: ui.ink }}>
            {formatSeconds(fact.durationSeconds)}
          </Text>
          <Text style={{ fontSize: 16, lineHeight: 22, color: ui.ink }}>
            {distanceText(fact.distanceMeters)} · {modeLabels[mode]}
          </Text>
          <Text style={{ fontSize: 16, lineHeight: 22, color: ui.faint }}>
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
