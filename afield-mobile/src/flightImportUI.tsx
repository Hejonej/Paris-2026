import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { Action, Field, P } from "./ui";
import { ui } from "./theme";
import { uploadImages } from "./captureMedia";
import { requestFlightExtraction } from "./flightExtraction";
import { defaultKind, flightSummary, parseFlightText } from "./flightCapture";
import type { FlightCandidate, FlightKind } from "./flightCapture";

export const KIND_LABEL: Record<FlightKind, string> = {
  arrival: "여행 시작 · 도착",
  transfer: "도시 이동",
  departure: "여행 끝 · 출발",
};
type Row = { flight: FlightCandidate; kind: FlightKind; on: boolean };

// Booking screenshot (AI Worker) or pasted booking text (local parser) → reviewed flights.
// Nothing is saved until the traveler presses "추가".
export function FlightImport({
  trip,
  onAdd,
}: {
  trip: { start: string; end: string };
  onAdd: (picked: { flight: FlightCandidate; kind: FlightKind }[]) => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const year = Number(trip.start.slice(0, 4)) || new Date().getFullYear();
  const show = (found: FlightCandidate[], source: string) => {
    setRows(found.map((flight, i) => ({ flight, kind: defaultKind(flight, trip, i, found.length), on: true })));
    setNote(
      found.length
        ? `${source}에서 항공편 ${found.length}개를 찾았어요. 확인하고 추가해 주세요.`
        : `${source}에서 항공편을 찾지 못했어요. 출발·도착 시각과 공항 코드(ICN 등)가 보이는지 확인해 주세요.`,
    );
  };
  async function fromScreenshot() {
    setNote("");
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 4,
      quality: 1,
      exif: false,
    }).catch(() => undefined);
    if (!picked || picked.canceled || !picked.assets?.length) return;
    setBusy("항공권 읽는 중…");
    try {
      const images = await uploadImages(
        picked.assets.map((a, i) => ({ id: "f" + i, uri: a.uri, width: a.width, height: a.height })),
      );
      show(await requestFlightExtraction(images, year), "캡처");
    } catch (e) {
      setRows([]);
      setNote(e instanceof Error ? e.message : "항공권을 읽지 못했어요.");
      setPasting(true);
    } finally {
      setBusy("");
    }
  }
  function fromText(value: string) {
    show(parseFlightText(value, year), "붙여 넣은 글");
  }
  const chosen = rows.filter((r) => r.on);
  return (
    <View style={{ paddingVertical: 8, marginBottom: 8 }}>
      <Action title={busy || "📷 항공권 캡처로 자동 입력"} disabled={!!busy} onPress={fromScreenshot} />
      <Action
        title="예약 내역 글자 붙여넣기"
        tone="link"
        onPress={() => setPasting((v) => !v)}
      />
      {pasting && (
        <>
          <P>
            예약 메일·앱의 글자를 복사해 붙여 넣으세요. 캡처 사진에서는 글자를 길게 눌러
            ‘모두 선택 → 복사’할 수 있어요. 휴대폰 안에서만 읽어요.
          </P>
          <Field
            accessibilityLabel="예약 내역 글자"
            multiline
            value={text}
            onChangeText={setText}
            placeholder={"21:40 ICN 인천국제공항\nTW501\n12월 19일\n10:15 SYD 시드니"}
            style={{ minHeight: 120, textAlignVertical: "top" }}
          />
          <Action
            title="클립보드에서 붙여넣기"
            secondary
            onPress={async () => {
              const v = await Clipboard.getStringAsync().catch(() => "");
              setText(v);
              if (v) fromText(v);
            }}
          />
          <Action title="이 글에서 항공편 찾기" secondary disabled={!text.trim()} onPress={() => fromText(text)} />
        </>
      )}
      {!!note && <P>{note}</P>}
      {rows.map((row, i) => {
        const sum = flightSummary(row.flight);
        const set = (patch: Partial<Row>) =>
          setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
        return (
          <View
            key={i}
            style={{ borderTopWidth: 1, borderColor: ui.line, paddingVertical: 12, opacity: row.on ? 1 : 0.5 }}
          >
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: row.on }}
              accessibilityLabel={`${sum.title} 추가`}
              onPress={() => set({ on: !row.on })}
              style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}
            >
              <Text style={{ fontSize: 18, color: row.on ? ui.ink : ui.muted }}>{row.on ? "☑" : "☐"}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: ui.ink, fontSize: 16, fontWeight: "600" }}>{sum.title}</Text>
                <Text style={{ color: ui.muted, fontSize: 14, marginTop: 2 }}>
                  {[sum.airline, sum.detail].filter(Boolean).join(" · ")}
                </Text>
              </View>
            </Pressable>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8, marginLeft: 28 }}>
              {(["arrival", "transfer", "departure"] as const).map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: row.kind === k }}
                  onPress={() => set({ kind: k })}
                  style={{
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: row.kind === k ? ui.ink : ui.line,
                    backgroundColor: row.kind === k ? ui.ink : "transparent",
                  }}
                >
                  <Text style={{ fontSize: 13, color: row.kind === k ? "#fff" : ui.muted }}>
                    {KIND_LABEL[k]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
      {rows.length > 0 && (
        <Action
          title={`선택한 항공편 ${chosen.length}개 추가`}
          disabled={!chosen.length}
          onPress={() => {
            onAdd(chosen.map(({ flight, kind }) => ({ flight, kind })));
            setRows([]);
            setText("");
            setPasting(false);
            setNote("");
          }}
        />
      )}
    </View>
  );
}
