import React from "react";
import { Pressable, Text, View } from "react-native";
import { ui } from "./theme";
import { airports } from "./airports";
import type { Flight } from "./planner";

const KIND: Record<Flight["kind"], string> = {
  arrival: "여행 시작",
  transfer: "도시 이동",
  departure: "여행 끝",
};
// "인천국제공항 · ICN" → { code: "ICN", place: "서울 인천" }
export function ticketSide(label = "") {
  const code = label.match(/\b([A-Z]{3})\s*$/)?.[1] || "";
  const entry = code ? airports.find((a) => a[0] === code) : undefined;
  const place = entry ? entry[4] : label.replace(/\s*·\s*[A-Z]{3}\s*$/, "");
  return { code: code || "···", place };
}
const md = (d?: string) => {
  if (!d) return "";
  const t = new Date(d + "T12:00:00Z");
  const w = "일월화수목금토"[t.getUTCDay()];
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${w})`;
};

// A saved flight drawn like a paper boarding pass: route on top, a perforation, then the stub.
export function FlightTicket({
  flight,
  onEdit,
  onDelete,
  onKind,
  note,
}: {
  flight: Flight;
  onEdit: () => void;
  onDelete: () => void;
  onKind: (kind: Flight["kind"]) => void;
  note?: string;
}) {
  const from = ticketSide(flight.fromAirport);
  const to = ticketSide(flight.toAirport);
  const departDate = flight.departDate || flight.date;
  const arriveDate = flight.arriveDate || departDate;
  const nextDay = arriveDate > departDate;
  return (
    <View
      accessibilityLabel={`항공권 ${flight.number || ""} ${from.code}에서 ${to.code}`}
      style={{ marginVertical: 10 }}
    >
      <View
        style={{
          borderWidth: 1,
          borderColor: ui.line,
          borderRadius: 14,
          backgroundColor: ui.surface,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingHorizontal: 16,
            paddingVertical: 10,
            backgroundColor: ui.ink,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600", letterSpacing: 0.4 }}>
            {[flight.airline, flight.number].filter(Boolean).join("  ") || "항공편"}
          </Text>
          <Text style={{ color: "#fff", fontSize: 13, opacity: 0.8 }}>BOARDING PASS</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", paddingHorizontal: 16, paddingTop: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 34, fontWeight: "700", color: ui.ink, letterSpacing: 1 }}>{from.code}</Text>
            <Text numberOfLines={1} style={{ fontSize: 13, color: ui.muted }}>{from.place}</Text>
          </View>
          <Text style={{ fontSize: 20, color: ui.muted, paddingBottom: 22, paddingHorizontal: 8 }}>✈</Text>
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            <Text style={{ fontSize: 34, fontWeight: "700", color: ui.ink, letterSpacing: 1 }}>{to.code}</Text>
            <Text numberOfLines={1} style={{ fontSize: 13, color: ui.muted, textAlign: "right" }}>{to.place}</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: ui.muted }}>출발 · 현지</Text>
            <Text style={{ fontSize: 22, fontWeight: "600", color: ui.ink }}>{flight.departTime || flight.time}</Text>
            <Text style={{ fontSize: 13, color: ui.muted }}>{md(departDate)}</Text>
          </View>
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            <Text style={{ fontSize: 13, color: ui.muted }}>도착 · 현지</Text>
            <Text style={{ fontSize: 22, fontWeight: "600", color: ui.ink }}>
              {flight.arriveTime || "--:--"}
              {nextDay ? <Text style={{ fontSize: 13, color: ui.danger }}> +1</Text> : null}
            </Text>
            <Text style={{ fontSize: 13, color: ui.muted }}>{md(arriveDate)}</Text>
          </View>
        </View>
        {/* Perforation between the pass and its stub. */}
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ width: 9, height: 18, borderTopRightRadius: 9, borderBottomRightRadius: 9, backgroundColor: ui.bg, borderWidth: 1, borderLeftWidth: 0, borderColor: ui.line, marginLeft: -1 }} />
          <View style={{ flex: 1, borderTopWidth: 1, borderStyle: "dashed", borderColor: ui.line, marginHorizontal: 4 }} />
          <View style={{ width: 9, height: 18, borderTopLeftRadius: 9, borderBottomLeftRadius: 9, backgroundColor: ui.bg, borderWidth: 1, borderRightWidth: 0, borderColor: ui.line, marginRight: -1 }} />
        </View>
        <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {(["arrival", "transfer", "departure"] as const).map((k) => (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ selected: flight.kind === k }}
                accessibilityLabel={`${flight.number || "항공편"} ${KIND[k]}`}
                onPress={() => flight.kind !== k && onKind(k)}
                style={{
                  paddingVertical: 5,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: flight.kind === k ? ui.ink : ui.line,
                  backgroundColor: flight.kind === k ? ui.ink : "transparent",
                }}
              >
                <Text style={{ fontSize: 13, color: flight.kind === k ? "#fff" : ui.muted }}>{KIND[k]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ fontSize: 13, color: ui.muted, marginTop: 8, lineHeight: 18 }}>
            {flight.kind === "arrival"
              ? `도착 후 ${flight.buffer}분은 입국·수하물 시간으로 비워 둬요.`
              : flight.kind === "departure"
                ? `출발 ${flight.buffer}분 전부터는 공항 시간으로 비워 둬요.`
                : `출발 ${flight.buffer}분 전과 도착 후 ${flight.buffer}분을 비워 둬요.`}
          </Text>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 6 }}>
            <Pressable accessibilityRole="button" onPress={onEdit} style={{ paddingVertical: 6 }}>
              <Text style={{ fontSize: 14, color: ui.blue }}>수정</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`${flight.number || "항공편"} 삭제`} onPress={onDelete} style={{ paddingVertical: 6 }}>
              <Text style={{ fontSize: 14, color: ui.muted }}>삭제</Text>
            </Pressable>
          </View>
        </View>
      </View>
      {!!note && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 13, color: ui.ink, marginTop: 6 }}>
          {note}
        </Text>
      )}
    </View>
  );
}
