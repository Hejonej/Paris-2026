import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Linking,
  StyleSheet,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTripParams } from "../../../route";
import { useTrips } from "../../../store";
import { Sheet } from "../../../sheet";
import { placeText } from "../../../placeText";
import { editHaptic } from "../../../haptics";
import { ui } from "../../../theme";
import {
  buildLiveProposal,
  defaultSelection,
  toggleChange,
  intentLabels,
  type LiveIntent,
  type LiveChange,
  type LiveProposal,
} from "../../../liveReplan";
import { commonZones, deviceZone, weekdayKo } from "../../../localTime";

const intents: { key: LiveIntent; hint: string }[] = [
  { key: "must_other_day", hint: "가장 빠른 날의 빈 시간에 넣어요" },
  { key: "prefer_later", hint: "여유 있는 날로, 자리가 없으면 그대로 둬요" },
  { key: "reoptimize_today", hint: "지금 이후 오늘 일정도 함께 조정해요" },
  { key: "drop", hint: "이번 일정에서만 빼요 · 장소와 출처는 보관" },
];
const endChoices = [
  { label: "계획대로", value: "" },
  { label: "17:00", value: "17:00" },
  { label: "18:00", value: "18:00" },
  { label: "19:00", value: "19:00" },
  { label: "20:00", value: "20:00" },
];
const short = (date: string) =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} (${weekdayKo(date)})`;
const zoneLabel = (zone: string) =>
  ({
    "Australia/Melbourne": "멜버른",
    "Australia/Sydney": "시드니",
    "Asia/Shanghai": "상하이",
    "Asia/Seoul": "서울",
    "Asia/Tokyo": "도쿄",
    "Europe/Paris": "파리",
  })[zone] || zone;

export default function LiveReplan() {
  const params = useTripParams();
  const { tripId, date, entryId } = params;
  const store = useTrips();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trip = store.trips.find((t) => t.id === tripId && !t.deletedAt);
  const initial = (
    ["must_other_day", "prefer_later", "reoptimize_today", "drop"] as const
  ).includes(params.intent as LiveIntent)
    ? (params.intent as LiveIntent)
    : "prefer_later";
  const [intent, setIntent] = useState<LiveIntent>(initial);
  const [todayEnd, setTodayEnd] = useState("");
  const [tick, setTick] = useState(() => Date.now());
  const [selected, setSelected] = useState<string[] | null>(null);
  const [showProtected, setShowProtected] = useState(false);
  const [zoneSheet, setZoneSheet] = useState(false);
  const [error, setError] = useState("");
  const done = useRef(false);
  const frozen = useRef<{ proposal: LiveProposal | null; error: string }>({
    proposal: null,
    error: "",
  });

  const computed = useMemo(() => {
    if (done.current) return frozen.current;
    if (!trip) return { proposal: null, error: "여행을 찾지 못했어요." };
    try {
      return {
        proposal: buildLiveProposal(trip, {
          intent,
          entryId,
          date: date || undefined,
          todayEnd: todayEnd || undefined,
          nowMs: tick,
        }),
        error: "",
      };
    } catch (e) {
      return {
        proposal: null,
        error: e instanceof Error ? e.message : "제안을 만들지 못했어요.",
      };
    }
  }, [trip, intent, entryId, date, todayEnd, tick]);
  frozen.current = computed;
  const proposal = computed.proposal;
  const chosen = useMemo(
    () =>
      proposal
        ? (selected ?? defaultSelection(proposal)).filter((id) =>
            proposal.changes.some((c) => c.id === id),
          )
        : [],
    [proposal, selected],
  );
  const isToday = !!proposal && proposal.target.from?.date === proposal.now.date;
  const visibleIntents = intents.filter(
    (i) =>
      i.key !== "reoptimize_today" ||
      (date && proposal ? date === proposal.now.date : false) ||
      intent === "reoptimize_today",
  );

  function pick(next: LiveIntent) {
    editHaptic();
    setIntent(next);
    setSelected(null);
    setError("");
    setTick(Date.now());
  }
  function apply() {
    if (!proposal || !chosen.length) return;
    const r = store.applyLiveReplan(tripId, proposal, chosen);
    if (!r.ok) {
      setError(r.message);
      setTick(Date.now());
      setSelected(null);
      return;
    }
    done.current = true;
    editHaptic();
    // Return to the itinerary the user came from; the persisted undo banner
    // there shows what changed. Fall back to an explicit route if opened cold.
    if (router.canGoBack()) router.back();
    else
      router.replace({
        pathname: "/trip/[tripId]/itinerary",
        params: {
          tripId,
          date: date || r.changedDates?.[0] || "",
          liveApplied: proposal.id,
        },
      });
  }

  if (!trip)
    return (
      <View style={styles.center}>
        <Text style={styles.body}>여행을 찾지 못했어요.</Text>
      </View>
    );

  const groups = proposal
    ? [...new Set(proposal.changes.map((c) => c.group))].map((g) =>
        proposal.changes.filter((c) => c.group === g),
      )
    : [];
  const name = placeText(proposal?.target.name || "");

  return (
    <View style={{ flex: 1, backgroundColor: ui.surface }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
      >
        {/* Context: local time and the stop that failed */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="기준 시간대 바꾸기"
          onPress={() => setZoneSheet(true)}
          style={styles.context}
        >
          <Ionicons name="time-outline" size={16} color={ui.muted} />
          <Text style={styles.contextText} numberOfLines={1}>
            {proposal
              ? `${zoneLabel(proposal.now.timeZone)} ${short(proposal.now.date)} ${proposal.now.time} 기준`
              : "현지 시간 확인 중"}
            {proposal?.now.deviceDiffers ? " · 기기 시간과 다름" : ""}
          </Text>
          <Text style={styles.contextLink}>변경</Text>
        </Pressable>
        <View style={styles.target}>
          <Text style={styles.eyebrow}>못 가게 된 곳</Text>
          <Text style={styles.targetName} numberOfLines={2}>
            {name || "장소"}
          </Text>
          {!!proposal?.target.from && (
            <Text style={styles.meta}>
              {short(proposal.target.from.date)} {proposal.target.from.time}
            </Text>
          )}
        </View>

        {/* Intent */}
        <View style={styles.section}>
          {visibleIntents.map((i) => {
            const on = i.key === intent;
            return (
              <Pressable
                key={i.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => pick(i.key)}
                style={[styles.row, styles.hair]}
              >
                <Ionicons
                  name={on ? "radio-button-on" : "radio-button-off"}
                  size={20}
                  color={on ? ui.ink : ui.muted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, on && { fontWeight: "700" }]}>
                    {intentLabels[i.key]}
                  </Text>
                  <Text style={styles.rowHint}>{i.hint}</Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              date &&
              router.push({
                pathname: "/trip/[tripId]/edit-itinerary",
                params: { tripId, date, entryId },
              })
            }
            disabled={!date}
            style={[styles.row, styles.hair, !date && { opacity: 0.4 }]}
          >
            <Ionicons name="create-outline" size={20} color={ui.muted} />
            <Text style={[styles.rowTitle, { flex: 1 }]}>
              직접 날짜·시간 정하기
            </Text>
            <Ionicons name="chevron-forward" size={16} color={ui.muted} />
          </Pressable>
        </View>

        {intent === "reoptimize_today" && isToday && (
          <View style={styles.chips}>
            <Text style={styles.chipLabel}>오늘 마칠 시간</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {endChoices.map((c) => {
                const on = c.value === todayEnd;
                return (
                  <Pressable
                    key={c.label}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setTodayEnd(c.value);
                      setSelected(null);
                      setTick(Date.now());
                    }}
                    style={[styles.chip, on && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, on && { color: "#fff" }]}>
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Diff */}
        <Text style={styles.header}>변경안</Text>
        {!!computed.error && (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {computed.error}
          </Text>
        )}
        {!!error && (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        )}
        {proposal && !proposal.changes.length && !proposal.notPlaced.length && (
          <Text style={styles.body}>바꿀 일정이 없어요.</Text>
        )}
        {groups.map((g) => (
          <ChangeGroup
            key={g[0].group}
            changes={g}
            chosen={chosen}
            onToggle={(id) => {
              editHaptic();
              setSelected(toggleChange(proposal!, chosen, id));
            }}
          />
        ))}
        {proposal?.notPlaced.map((n) => (
          <View key={"np" + n.entryId} style={[styles.item, styles.hair]}>
            <Ionicons name="alert-circle-outline" size={18} color={ui.danger} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>
                {placeText(n.name)} · 자리를 찾지 못했어요
              </Text>
              <Text style={styles.rowHint}>{n.reason}</Text>
            </View>
          </View>
        ))}
        {proposal?.warnings.map((w) => (
          <Text key={w} style={styles.note}>
            {w}
          </Text>
        ))}
        {!!proposal && (
          <Text style={styles.note}>
            오프라인 임시 제안이에요. 운영시간·휴무·이동 시간은 확인되지
            않았어요. 적용 전 지도에서 확인해 주세요. 체류시간은 예상치예요.
          </Text>
        )}

        {/* Protected */}
        {!!proposal?.protectedItems.length && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showProtected }}
              onPress={() => setShowProtected(!showProtected)}
              style={[styles.row, styles.hair, { marginTop: 8 }]}
            >
              <Ionicons name="lock-closed-outline" size={16} color={ui.muted} />
              <Text style={[styles.rowTitle, { flex: 1 }]}>
                그대로 두는 일정 {proposal.protectedItems.length}개
              </Text>
              <Ionicons
                name={showProtected ? "chevron-up" : "chevron-down"}
                size={16}
                color={ui.muted}
              />
            </Pressable>
            {showProtected &&
              proposal.protectedItems.slice(0, 40).map((p) => (
                <View key={p.date + p.entryId} style={styles.protectedRow}>
                  <Text style={styles.protectedTime}>
                    {short(p.date)} {p.time}
                  </Text>
                  <Text style={styles.protectedName} numberOfLines={1}>
                    {placeText(p.name)}
                  </Text>
                  <Text style={styles.protectedWhy}>{p.reason}</Text>
                </View>
              ))}
          </>
        )}
      </ScrollView>

      {/* Sticky approval bar */}
      <View
        style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          style={[styles.barButton, styles.barSecondary]}
        >
          <Text style={styles.barSecondaryText}>취소</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !chosen.length }}
          disabled={!chosen.length}
          onPress={apply}
          style={[
            styles.barButton,
            styles.barPrimary,
            !chosen.length && { opacity: 0.35 },
          ]}
        >
          <Text style={styles.barPrimaryText}>
            {chosen.length ? `${chosen.length}개 변경 적용` : "선택한 변경 없음"}
          </Text>
        </Pressable>
      </View>

      <Sheet
        visible={zoneSheet}
        title="기준 시간대"
        onClose={() => setZoneSheet(false)}
      >
        <Text style={styles.rowHint}>
          ‘지금 이후’ 판단에 쓰는 시간대예요. 여행지에 맞게 골라 주세요.
        </Text>
        {[...new Set([...commonZones, deviceZone()])].map((z) => (
          <Pressable
            key={z}
            accessibilityRole="radio"
            accessibilityState={{ checked: proposal?.now.timeZone === z }}
            onPress={() => {
              const r = store.setTripTimeZone(tripId, z);
              if (!r.ok) setError(r.message);
              setZoneSheet(false);
              setSelected(null);
              setTick(Date.now());
            }}
            style={[styles.row, styles.hair]}
          >
            <Ionicons
              name={
                proposal?.now.timeZone === z
                  ? "radio-button-on"
                  : "radio-button-off"
              }
              size={20}
              color={ui.ink}
            />
            <Text style={[styles.rowTitle, { flex: 1 }]}>
              {zoneLabel(z)}
              {z === deviceZone() ? " · 이 기기" : ""}
            </Text>
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}

function ChangeGroup({
  changes,
  chosen,
  onToggle,
}: {
  changes: LiveChange[];
  chosen: string[];
  onToggle: (id: string) => void;
}) {
  const first = changes[0];
  const active = changes.find((c) => chosen.includes(c.id));
  const shown = active || first;
  const alternatives = changes.filter((c) => c.id !== shown.id);
  const on = !!active;
  const mapQuery = shown.mapQuery;
  return (
    <View style={[styles.item, styles.hair]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={`${placeText(shown.name)} 변경 선택`}
        onPress={() => onToggle(shown.id)}
        hitSlop={8}
        style={styles.check}
      >
        <Ionicons
          name={on ? "checkbox" : "square-outline"}
          size={22}
          color={on ? ui.ink : ui.muted}
        />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {placeText(shown.name)}
        </Text>
        <View style={styles.diff}>
          {shown.before ? (
            <Text style={styles.before}>
              {short(shown.before.date)} {shown.before.time}
            </Text>
          ) : (
            <Text style={styles.before}>보류 목록</Text>
          )}
          <Ionicons name="arrow-forward" size={13} color={ui.muted} />
          <Text style={styles.after}>
            {shown.after
              ? `${short(shown.after.date)} ${shown.after.time}`
              : shown.kind === "drop"
                ? "이번 여행에서 제외"
                : "보류 (날짜 미정)"}
          </Text>
        </View>
        <Text style={styles.rowHint}>{shown.reason}</Text>
        <View style={styles.checks}>
          {shown.checks.map((k) => (
            <Text
              key={k.label}
              style={[
                styles.checkText,
                k.state === "warning" && { color: ui.danger },
              ]}
            >
              {k.state === "ok" ? "✓ " : k.state === "warning" ? "! " : "? "}
              {k.label}
            </Text>
          ))}
        </View>
        {!!shown.dependsOn.length && (
          <Text style={styles.checkText}>
            앞 일정이 옮겨져야 들어가는 자리예요.
          </Text>
        )}
        {!!mapQuery && shown.after && (
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              Linking.openURL(
                "https://www.google.com/maps/search/?api=1&query=" +
                  encodeURIComponent(mapQuery),
              ).catch(() => {})
            }
            style={styles.inlineLink}
          >
            <Text style={styles.link}>지도에서 운영시간 확인</Text>
          </Pressable>
        )}
        {alternatives.length > 0 && (
          <View style={styles.alts}>
            {alternatives.map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                onPress={() => onToggle(c.id)}
                style={styles.alt}
              >
                <Text style={styles.altText}>
                  {c.after
                    ? `${short(c.after.date)} ${c.after.time}`
                    : c.kind === "hold"
                      ? "보류로"
                      : "제외"}
                  {c.checks.some((k) => k.state === "warning") ? " !" : ""}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  body: { fontSize: 15, color: ui.muted, paddingHorizontal: 20, paddingVertical: 8 },
  context: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 20,
    backgroundColor: ui.subtle,
  },
  contextText: { flex: 1, fontSize: 13, color: ui.muted, fontVariant: ["tabular-nums"] },
  contextLink: { fontSize: 13, fontWeight: "600", color: ui.blue },
  target: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  eyebrow: { fontSize: 12, fontWeight: "600", color: ui.muted },
  targetName: { fontSize: 22, fontWeight: "700", color: ui.ink, letterSpacing: -0.4, marginTop: 2 },
  meta: { fontSize: 14, color: ui.muted, marginTop: 2, fontVariant: ["tabular-nums"] },
  section: { marginTop: 6 },
  header: {
    fontSize: 13,
    fontWeight: "700",
    color: ui.muted,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  hair: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: ui.line },
  rowTitle: { fontSize: 16, color: ui.ink, fontWeight: "500" },
  rowHint: { fontSize: 13, lineHeight: 18, color: ui.muted, marginTop: 2 },
  chips: { paddingLeft: 20, paddingTop: 10, gap: 6 },
  chipLabel: { fontSize: 12, fontWeight: "600", color: ui.muted },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: ui.line,
    marginRight: 6,
  },
  chipOn: { backgroundColor: ui.ink, borderColor: ui.ink },
  chipText: { fontSize: 14, color: ui.ink, fontVariant: ["tabular-nums"] },
  item: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  check: { width: 28, alignItems: "center", paddingTop: 1 },
  diff: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3, flexWrap: "wrap" },
  before: {
    fontSize: 14,
    color: ui.muted,
    textDecorationLine: "line-through",
    fontVariant: ["tabular-nums"],
  },
  after: { fontSize: 14, fontWeight: "700", color: ui.ink, fontVariant: ["tabular-nums"] },
  checks: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2, marginTop: 6 },
  checkText: { fontSize: 12, color: ui.muted },
  inlineLink: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
  link: { fontSize: 13, fontWeight: "600", color: ui.blue },
  alts: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  alt: {
    minHeight: 34,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderRadius: 7,
    backgroundColor: ui.subtle,
  },
  altText: { fontSize: 13, color: ui.ink, fontVariant: ["tabular-nums"] },
  errorText: { fontSize: 14, color: ui.danger, paddingHorizontal: 20, paddingVertical: 6 },
  note: { fontSize: 12, lineHeight: 17, color: ui.muted, paddingHorizontal: 20, paddingTop: 8 },
  protectedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    minHeight: 34,
  },
  protectedTime: { width: 104, fontSize: 12, color: ui.muted, fontVariant: ["tabular-nums"] },
  protectedName: { flex: 1, fontSize: 14, color: ui.ink },
  protectedWhy: { fontSize: 12, color: ui.muted },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: ui.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: ui.line,
  },
  barButton: { minHeight: 50, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  barSecondary: { paddingHorizontal: 20, backgroundColor: ui.subtle },
  barSecondaryText: { fontSize: 16, fontWeight: "600", color: ui.ink },
  barPrimary: { flex: 1, backgroundColor: ui.ink },
  barPrimaryText: { fontSize: 16, fontWeight: "700", color: "#fff" },
});
